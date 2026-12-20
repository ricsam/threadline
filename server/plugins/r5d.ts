import { pluginRegistry, r5dDisplayName, type ExternalLink, type R5dManualLink } from "../../shared/plugins";
import {
  PluginError,
  safeUrl,
  serviceUrl,
  type PluginContext,
  type PluginDefinition,
} from "./index";
import { r5dMcpTools } from "./r5d-mcp";

type Session = {
  id: string;
  name?: string;
  branchName?: string;
  parentSessionId?: string | null;
  status: string;
  statusVersion?: number | null;
  /** The tracker items the session works on, in any tracker's shape. Only their URLs matter here. */
  workItems?: unknown[];
  /** Present (not null) when the session started from a launch link, on the branch it was launched for. */
  launch?: unknown;
  links: { session: string; branch?: string };
};
type Snapshot = { sessions: Session[]; cursor: string };
type Event = {
  id: string;
  sequence?: number;
  type: string;
  data: {
    session?: Session;
    sessionId?: string;
    status?: string;
    version?: number;
    sessionIds?: string[];
    reviewRequest?: { url: string; title: string; status: string };
  };
};
type Feed = {
  events: Event[];
  cursor: string;
  truncated?: boolean;
  hasMore?: boolean;
};
type State = {
  cursor: string;
  sessions: Record<string, Session>;
  seen: string[];
  reviews: Record<
    string,
    { sessionIds: string[]; title: string; status: string }
  >;
};
class Fatal extends Error {
  constructor(readonly status: number) {
    super("r5d access unavailable");
  }
}
/** Shown in the workspace's plugin settings, naming the service as the workspace calls it. */
const fatalMessage = (status: number, name: string) =>
  status === 401
    ? `${name} rejected the team API key. Enter a valid key and save to restart.`
    : `The ${name} team was not found. Check the team URL name and save to restart.`;
/** Octomerge's team API keys: `otti_team_…` since Octomerge's credential rename, and
 * `r5d_team_…`, which keys made before it keep and Octomerge still accepts. */
const teamKey = /^(?:otti|r5d)_team_[0-9a-f]{20}_[0-9a-f]{64}$/;
async function request<T>(context: PluginContext, suffix: string): Promise<T> {
  const base = serviceUrl(
    String(context.values.baseUrl),
    context.allowInsecureLocalhost,
  );
  const url = new URL(
    `${base.pathname.replace(/\/$/, "")}/api/v1/teams/${encodeURIComponent(String(context.values.team))}${suffix}`,
    base,
  );
  if (url.origin !== base.origin)
    throw new PluginError(`Invalid ${context.name} service URL`);
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${context.values.apiKey}` },
    redirect: "error",
    signal: AbortSignal.any([context.signal, AbortSignal.timeout(45_000)]),
  });
  if (response.status === 401 || response.status === 404) {
    await response.body?.cancel();
    throw new Fatal(response.status);
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error("r5d request failed");
  }
  return response.json() as Promise<T>;
}
const statuses = new Set([
  "provisioning",
  "running",
  "waiting_for_input",
  "completed",
  "failed",
  "stopped",
  "idle",
]);
const label = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1).replaceAll("_", " ");
const cursor = (value: unknown): value is string =>
  typeof value === "string" &&
  /^(0|[1-9]\d*)$/.test(value) &&
  Number.isSafeInteger(Number(value));
const ids = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((id) => typeof id === "string");
function validSession(value: unknown): value is Session {
  if (!value || typeof value !== "object") return false;
  const s = value as Session;
  if (
    typeof s.id !== "string" ||
    !s.id ||
    !statuses.has(s.status) ||
    (s.name !== undefined && typeof s.name !== "string") ||
    (s.branchName !== undefined && typeof s.branchName !== "string") ||
    (s.parentSessionId != null && typeof s.parentSessionId !== "string") ||
    !s.links ||
    typeof s.links.session !== "string" ||
    (s.links.branch !== undefined && typeof s.links.branch !== "string") ||
    (s.statusVersion != null &&
      (!Number.isSafeInteger(s.statusVersion) || s.statusVersion < 0)) ||
    // Work items are display data of any tracker: unreadable items are skipped
    // when matching issues, never a reason to drop the session.
    (s.workItems !== undefined && !Array.isArray(s.workItems))
  )
    return false;
  try {
    safeUrl(s.links.session);
    if (s.links.branch !== undefined) safeUrl(s.links.branch);
  } catch {
    return false;
  }
  return true;
}
/** The issues of this deployment that a session's work items name by their
 * canonical URL. The item's other fields (a source, labels) never matter. */
function issueIds(session: Session, context: PluginContext) {
  const base = new URL(context.baseUrl);
  const ids = new Set<string>();
  for (const item of session.workItems ?? []) {
    const value = item && typeof item === "object" ? (item as { url?: unknown }).url : undefined;
    if (typeof value !== "string") continue;
    try {
      const url = new URL(value),
        match = /^\/w\/([a-z0-9]+(?:-[a-z0-9]+)*)\/issues\/([1-9]\d*)$/.exec(url.pathname);
      if (
        url.origin === base.origin &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash &&
        match && Number.isSafeInteger(Number(match[2]))
      ) {
        const issueId = context.resolveIssue(match[1]!, match[2]!);
        if (issueId) ids.add(issueId);
      }
    } catch {
      /* Foreign or malformed work item. */
    }
  }
  return [...ids];
}
function tone(status: string): ExternalLink["tone"] {
  return status === "completed" || status === "merged"
    ? "success"
    : status === "failed"
      ? "danger"
      : status === "waiting_for_input" || status === "stopped"
        ? "warning"
        : status === "running" || status === "provisioning" || status === "open"
          ? "info"
          : "neutral";
}
type Binding = Pick<R5dManualLink, "url" | "kind">;
const bindingKey = (issueId: string) => `manual:${issueId}`;
const bindings = (context: PluginContext, issueId: string) =>
  (context.get(bindingKey(issueId)) as Binding[] | undefined) ?? [];

/** Only canonical team pages from this configured deployment can be linked.
 * Pasted URLs are matched against the feed below, never fetched. */
function teamUrl(context: PluginContext, value: string): string {
  try {
    if (!value || value.length > 4096 || /[\s\\]/.test(value)) throw new Error();
    const url = safeUrl(value), base = safeUrl(String(context.values.baseUrl));
    const prefix = `${base.pathname.replace(/\/$/, "")}/t/${encodeURIComponent(String(context.values.team))}/`;
    if (url.origin !== base.origin || url.search || url.hash || !url.pathname.startsWith(prefix))
      throw new Error();
    return url.href;
  } catch {
    throw new PluginError(`Paste a shared session or branch URL from the configured ${context.name} team, without credentials, a query or a fragment.`);
  }
}
function currentSessions(context: PluginContext, state: State | undefined): Session[] {
  return Object.values(state?.sessions ?? {}).flatMap((session) => {
    if (!validSession(session)) return [];
    try {
      return [{ ...session, links: {
        session: teamUrl(context, session.links.session),
        ...(session.links.branch ? { branch: teamUrl(context, session.links.branch) } : {}),
      } }];
    } catch {
      return [];
    }
  });
}
type FeedIndex = {
  /** What the workspace calls the r5d service: its badges and fallback titles
   * name it, so the index is rebuilt when the plugin's Display name changes. */
  name: string;
  byId: Map<string, Session>;
  bySessionUrl: Map<string, Session>;
  byBranchUrl: Map<string, Session>;
  /** Shared sub-sessions by parent ID, wherever they work. */
  children: Map<string, Session[]>;
  /** Work-item associations by issue: launch sessions follow their branch, other sessions only themselves. */
  autoBranches: Map<string, Set<string>>;
  autoSessions: Map<string, Set<string>>;
  branchLinks: Map<string, ExternalLink>;
  branchReviews: Map<string, ExternalLink[]>;
  sessionReviews: Map<string, ExternalLink[]>;
  /** Built on first use: most sessions are never linked on their own. */
  sessionActivity: Map<string, { link: ExternalLink; reviews: ExternalLink[] }>;
};
const feedIndexes = new WeakMap<State, FeedIndex>();
const groupKey = (session: Session) => session.links.branch ?? session.links.session;
/** A launch work item names an issue for the branch the launch created for it;
 * an item added to any other session (on main, say) names only that session. */
const launched = (session: Session) => session.launch !== null && typeof session.launch === "object";
const statusOrder = ["running", "provisioning", "waiting_for_input", "failed", "stopped", "completed", "idle"];
function bindingSession(binding: Binding, index: FeedIndex): Session | undefined {
  return (binding.kind === "session" ? index.bySessionUrl : index.byBranchUrl).get(binding.url);
}
function push<T>(map: Map<string, T[]>, key: string, value: T) {
  const list = map.get(key) ?? [];
  list.push(value);
  map.set(key, list);
}
function associate(map: Map<string, Set<string>>, issueId: string, value: string) {
  const set = map.get(issueId) ?? new Set<string>();
  set.add(value);
  map.set(issueId, set);
}
/** One badge over several sessions: the most significant status wins, and the
 * menu keeps only parent IDs that are part of the same badge. */
function activityLink(kind: "branch" | "session", externalId: string, title: string, url: string, members: Session[], name: string): ExternalLink {
  const status = statusOrder.find((value) => members.some((session) => session.status === value))!;
  const visibleIds = new Set(members.map((session) => session.id));
  return {
    pluginId: "r5d",
    externalId,
    title,
    url,
    status: label(status),
    tone: tone(status),
    r5d: { kind, serviceName: name, sessions: members.map((session) => ({
      id: session.id,
      title: session.name || `${name} session`,
      url: session.links.session,
      status: label(session.status),
      tone: tone(session.status),
      parentSessionId: session.parentSessionId && visibleIds.has(session.parentSessionId) ? session.parentSessionId : null,
    })) },
  };
}
/** PluginService keeps one parsed feed object per committed poll. All expensive
 * validation, work-item resolution and grouping is shared by issue list rows. */
function feedIndex(context: PluginContext): FeedIndex {
  const state = context.get("feed") as State | undefined;
  const cached = state && feedIndexes.get(state);
  const name = context.name;
  if (cached && cached.name === name) return cached;
  const sessions = currentSessions(context, state);
  const index: FeedIndex = {
    name,
    byId: new Map(), bySessionUrl: new Map(), byBranchUrl: new Map(), children: new Map(),
    autoBranches: new Map(), autoSessions: new Map(),
    branchLinks: new Map(), branchReviews: new Map(), sessionReviews: new Map(), sessionActivity: new Map(),
  };
  const groups = new Map<string, Session[]>();
  const sessionGroups = new Map<string, string>();
  for (const session of sessions) {
    const key = groupKey(session), group = groups.get(key) ?? [];
    group.push(session);
    groups.set(key, group);
    sessionGroups.set(session.id, key);
    index.byId.set(session.id, session);
    index.bySessionUrl.set(session.links.session, session);
    if (session.links.branch) index.byBranchUrl.set(session.links.branch, session);
    if (session.parentSessionId != null) push(index.children, session.parentSessionId, session);
    for (const issueId of issueIds(session, context))
      if (launched(session)) associate(index.autoBranches, issueId, key);
      else associate(index.autoSessions, issueId, session.id);
  }
  for (const children of index.children.values()) children.sort((a, b) => a.id.localeCompare(b.id));
  for (const [url, group] of groups) {
    // Stable roots-first order; retain only visible parent IDs for the UI.
    group.sort((a, b) => Number(a.parentSessionId != null) - Number(b.parentSessionId != null) || a.id.localeCompare(b.id));
    const first = group[0]!;
    index.branchLinks.set(url, first.links.branch
      ? activityLink("branch", `branch:${url}`, group.find((session) => session.branchName)?.branchName || `${name} branch`, url, group, name)
      : activityLink("session", `session:${first.id}`, first.name || `${name} session`, url, group, name));
  }
  for (const [url, review] of Object.entries(state?.reviews ?? {})) {
    try { safeUrl(url); } catch { continue; }
    const keys = new Set(review.sessionIds.map((id) => sessionGroups.get(id)).filter((key): key is string => key !== undefined));
    const link: ExternalLink = { pluginId: "r5d", externalId: `review:${url}`, title: review.title, url, status: label(review.status), tone: tone(review.status) };
    for (const key of keys) push(index.branchReviews, key, link);
    for (const id of new Set(review.sessionIds)) if (index.byId.has(id)) push(index.sessionReviews, id, link);
  }
  if (state) feedIndexes.set(state, index);
  return index;
}
/** A session's badge: the session and its shared sub-sessions at any depth,
 * wherever they work, with the pull requests reported for any of them. */
function sessionActivity(index: FeedIndex, root: Session) {
  const cached = index.sessionActivity.get(root.id);
  if (cached) return cached;
  const members: Session[] = [], seen = new Set<string>(), queue = [root];
  while (queue.length) {
    const session = queue.shift()!;
    if (seen.has(session.id)) continue;
    seen.add(session.id);
    members.push(session);
    queue.push(...(index.children.get(session.id) ?? []));
  }
  const activity = {
    link: activityLink("session", `session:${root.id}`, root.name || `${index.name} session`, root.links.session, members, index.name),
    reviews: members.flatMap((session) => index.sessionReviews.get(session.id) ?? []),
  };
  index.sessionActivity.set(root.id, activity);
  return activity;
}
function hasAncestorIn(index: FeedIndex, id: string, candidates: Set<string>) {
  const seen = new Set([id]);
  for (let parent = index.byId.get(id)?.parentSessionId; parent && !seen.has(parent); parent = index.byId.get(parent)?.parentSessionId) {
    if (candidates.has(parent)) return true;
    seen.add(parent);
  }
  return false;
}
export function r5dSessionShared(context: PluginContext, sessionId: string): boolean {
  return feedIndex(context).byId.has(sessionId);
}
export function r5dManualLinks(context: PluginContext, issueId: string): R5dManualLink[] {
  const index = feedIndex(context);
  return bindings(context, issueId).map((binding) => {
    const session = bindingSession(binding, index);
    return {
      ...binding,
      available: !!session,
      // Never persist titles in a manual binding: revocation must not leave a
      // private session/branch title in the management UI.
      title: session
        ? (binding.kind === "branch" ? session.branchName || `${index.name} branch` : session.name || `${index.name} session`)
        : `Unavailable ${index.name} ${binding.kind}`,
    };
  });
}
/** A pasted team page (`url`), or an Octomerge session ID, such as an agent's own. */
export type R5dLinkTarget = { url: string } | { sessionId: string };
/** The session ID of a saved `/t/<team>/s/<session>` binding, readable even after revocation. */
function sessionIdOf(url: string): string | null {
  try {
    const match = /\/s\/([^/]+)$/.exec(new URL(url).pathname);
    return match ? decodeURIComponent(match[1]!) : null;
  } catch {
    return null;
  }
}
function addBinding(context: PluginContext, issueId: string, saved: Binding[], binding: Binding) {
  if (saved.some((existing) => existing.url === binding.url)) return;
  if (saved.length >= 50) throw new PluginError(`An issue can have at most 50 manual ${context.name} links. Remove a saved link first.`);
  context.set(bindingKey(issueId), [...saved, binding]);
}
export function changeR5dManualLink(context: PluginContext, issueId: string, target: R5dLinkTarget, remove: boolean): R5dManualLink[] {
  if ("sessionId" in target) {
    const { sessionId } = target;
    context.transaction(() => {
      const saved = bindings(context, issueId);
      const session = feedIndex(context).byId.get(sessionId);
      if (remove) {
        context.set(bindingKey(issueId), saved.filter((binding) =>
          binding.kind !== "session" || (binding.url !== session?.links.session && sessionIdOf(binding.url) !== sessionId)));
        return;
      }
      if (!session)
        // Agents link sessions by ID. The message names the service as the workspace calls it,
        // like the plugin's other messages; Threadline CLI 0.9.0 recognizes it to suggest --share,
        // and so did 0.6.0 to 0.8.0 while it said "the r5d team".
        throw new PluginError(`Session ${sessionId} is not shared with the ${context.name} team "${String(context.values.team)}". Share it read-only with that team in ${context.name}, then link it again.`);
      addBinding(context, issueId, saved, { url: session.links.session, kind: "session" });
    });
    return r5dManualLinks(context, issueId);
  }
  const url = teamUrl(context, target.url.trim());
  context.transaction(() => {
    const saved = bindings(context, issueId);
    if (remove) {
      // A revoked link remains removable; removing it again is a no-op.
      context.set(bindingKey(issueId), saved.filter((binding) => binding.url !== url));
      return;
    }
    if (saved.some((binding) => binding.url === url)) return;
    const index = feedIndex(context);
    const kind = index.bySessionUrl.has(url) ? "session" : index.byBranchUrl.has(url) ? "branch" : null;
    if (!kind) throw new PluginError(`This URL is not currently shared with the configured ${context.name} team. Share the session or branch with that team, then retry after the feed updates.`);
    addBinding(context, issueId, saved, { url, kind });
  });
  return r5dManualLinks(context, issueId);
}

/**
 * Derive from two independent state keys on every read, so an in-flight poll
 * cannot overwrite manual edits and session revocation immediately hides them.
 * Branch associations (branch links, launch work items) show every shared
 * session on the branch; session associations (session links, other work
 * items) show the session and its sub-sessions. Work already shown by another
 * badge gets no badge of its own.
 */
export function r5dLinks(context: PluginContext, issueId: string): ExternalLink[] {
  const index = feedIndex(context);
  const branches = new Set(index.autoBranches.get(issueId));
  const sessions = new Set(index.autoSessions.get(issueId));
  for (const binding of bindings(context, issueId)) {
    const session = bindingSession(binding, index);
    if (!session) continue;
    if (binding.kind === "branch") branches.add(groupKey(session));
    else sessions.add(session.id);
  }
  const result = new Map<string, ExternalLink>();
  for (const key of branches) {
    const link = index.branchLinks.get(key);
    if (link) result.set(link.externalId, link);
    // Reviews belong to the linked branch, including manual associations.
    for (const review of index.branchReviews.get(key) ?? []) result.set(review.externalId, review);
  }
  const roots = new Set([...sessions].filter((id) => !branches.has(groupKey(index.byId.get(id)!))));
  for (const id of roots) {
    if (hasAncestorIn(index, id, roots)) continue;
    const { link, reviews } = sessionActivity(index, index.byId.get(id)!);
    result.set(link.externalId, link);
    for (const review of reviews) result.set(review.externalId, review);
  }
  return [...result.values()].sort((a, b) => a.externalId.localeCompare(b.externalId));
}
function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}
export const r5dPlugin: PluginDefinition = {
  ...pluginRegistry.find((plugin) => plugin.id === "r5d")!,
  defaults: {
    baseUrl: "https://octomerge.dev",
    team: "",
    displayName: "",
    launchPrompt: "",
    projects: [],
  },
  publicFields: ["baseUrl", "team", "displayName", "launchPrompt", "projects"],
  displayName: r5dDisplayName,
  // The team key belongs to one team of one service.
  boundSecrets: [{ secret: "apiKey", settings: ["baseUrl", "team"], message: (name) => `Re-enter the team API key when changing the ${name} URL or team` }],
  mcpTools: r5dMcpTools,
  // Agents know Octomerge's CLI, otti: the tools are otti_…, and the plugin keeps its ID.
  mcpToolPrefix: "otti",
  mcpInstructions: "With the Octomerge plugin enabled in a workspace, otti_links_get, otti_link_add and otti_link_remove read and change which Octomerge sessions and branches its issues show. Threadline follows only Octomerge work shared with the Octomerge team that workspace's plugin is configured for.",
  async check(context) {
    if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(String(context.values.team)))
      throw new PluginError(`Invalid ${context.name} team URL name. Enter the team's URL segment, as in /t/TEAM.`);
    if (!teamKey.test(String(context.values.apiKey)))
      throw new PluginError(`Invalid ${context.name} team API key. Enter a team API key (otti_team_…) from the team's Integrations page.`);
    for (const mapping of context.values.projects as {
      remote: string;
      defaultBranch: string;
    }[]) {
      if (
        mapping.defaultBranch.length > 200 ||
        !/^(?:https?:\/\/|ssh:\/\/|git:\/\/|[^\s@:]+@[^\s:]+:)/.test(
          mapping.remote,
        )
      )
        throw new PluginError("Invalid git remote or default branch");
    }
    try {
      await request(context, "");
    } catch (error) {
      throw new PluginError(
        error instanceof Fatal
          ? fatalMessage(error.status, context.name)
          : `Unable to check ${context.name} team credentials`,
      );
    }
  },
  async task(context) {
    const saved = context.get("feed") as State | undefined;
    let state: State = saved ?? {
      cursor: "",
      sessions: {},
      seen: [],
      reviews: {},
    };
    // Old releases materialized per-session badges. Reads now derive all r5d
    // links from the feed, so discard that obsolete cache on first start.
    context.removeLinks();
    let list = !saved?.cursor,
      failures = 0;
    while (!context.signal.aborted) {
      try {
        if (list) {
          const snapshot = await request<Snapshot>(context, "/sessions");
          if (context.signal.aborted) return;
          if (!Array.isArray(snapshot.sessions) || !cursor(snapshot.cursor))
            throw new Error("Invalid r5d snapshot");
          // Preserve known reviews for surviving sessions only. Newly changed PR
          // state cannot be recovered from this list; it needs a subsequent event.
          const currentIds = new Set(
            snapshot.sessions.filter(validSession).map((s) => s.id),
          );
          const reviews: State["reviews"] = {};
          for (const [url, review] of Object.entries(state.reviews)) {
            const sessionIds = review.sessionIds.filter((id) =>
              currentIds.has(id),
            );
            if (sessionIds.length) reviews[url] = { ...review, sessionIds };
          }
          state = {
            cursor: snapshot.cursor,
            sessions: Object.fromEntries(
              snapshot.sessions
                .filter(validSession)
                .map((session) => [session.id, session]),
            ),
            seen: [],
            reviews,
          };
          context.set("feed", state);
          list = false;
        }
        const feed = await request<Feed>(
          context,
          `/events?after=${encodeURIComponent(state.cursor)}&wait=30`,
        );
        if (context.signal.aborted) return;
        if (feed.truncated) {
          list = true;
          continue;
        }
        if (!Array.isArray(feed.events) || !cursor(feed.cursor))
          throw new Error("Invalid r5d feed");
        const next = structuredClone(state);
        let sequence = Number(state.cursor);
        for (const event of feed.events) {
          if (
            !event ||
            typeof event.id !== "string" ||
            !event.data ||
            next.seen.includes(event.id)
          )
            continue;
          // Cursor is the last committed sequence; replayed old pages cannot resurrect revoked sessions.
          if (event.sequence !== undefined) {
            if (
              !Number.isSafeInteger(event.sequence) ||
              event.sequence <= sequence
            )
              continue;
            sequence = event.sequence;
          }
          const data = event.data;
          if (event.type === "share.revoked" && ids(data.sessionIds)) {
            for (const id of data.sessionIds ?? []) delete next.sessions[id];
            for (const [url, review] of Object.entries(next.reviews)) {
              review.sessionIds = review.sessionIds.filter((id) => next.sessions[id]);
              if (!review.sessionIds.length) delete next.reviews[url];
            }
          } else if (
            event.type === "session.shared" &&
            validSession(data.session)
          ) {
            const previous = next.sessions[data.session.id];
            if (
              !previous ||
              (data.session.statusVersion ?? -1) >
                (previous.statusVersion ?? -1)
            )
              next.sessions[data.session.id] = data.session;
          } else if (
            event.type === "session.status" &&
            validSession(data.session) &&
            data.sessionId === data.session.id &&
            typeof data.version === "number" &&
            Number.isSafeInteger(data.version) &&
            data.version >= 0 &&
            typeof data.status === "string" &&
            statuses.has(data.status)
          ) {
            const previous = next.sessions[data.sessionId];
            if (data.version > (previous?.statusVersion ?? -1))
              next.sessions[data.sessionId] = {
                ...data.session,
                status: data.status,
                statusVersion: data.version,
              };
          } else if (
            // A shared session's work items or name changed without a new
            // status: keep the newer view unless a later status already won.
            event.type === "session.updated" &&
            validSession(data.session) &&
            data.sessionId === data.session.id
          ) {
            const previous = next.sessions[data.sessionId];
            if (
              !previous ||
              (data.session.statusVersion ?? -1) >=
                (previous.statusVersion ?? -1)
            )
              next.sessions[data.sessionId] = data.session;
          } else if (
            event.type === "branch.review_request" &&
            data.reviewRequest &&
            ids(data.sessionIds)
          ) {
            try {
              safeUrl(data.reviewRequest.url);
            } catch {
              continue;
            }
            if (
              typeof data.reviewRequest.title !== "string" ||
              typeof data.reviewRequest.status !== "string"
            )
              continue;
            next.reviews[data.reviewRequest.url] = {
              sessionIds: data.sessionIds ?? [],
              title: data.reviewRequest.title,
              status: data.reviewRequest.status,
            };
          }
          next.seen.push(event.id);
        }
        if (Number(feed.cursor) < sequence)
          throw new Error("Invalid r5d cursor");
        next.seen = next.seen.slice(-10000);
        next.cursor =
          /^\d+$/.test(feed.cursor) &&
          /^\d+$/.test(state.cursor) &&
          BigInt(feed.cursor) < BigInt(state.cursor)
            ? state.cursor
            : feed.cursor;
        context.set("feed", next);
        state = next;
        failures = 0;
        context.status("running");
        // Real servers hold empty responses for 30s; avoid spinning against a broken proxy.
        if (!feed.hasMore && !feed.events.length)
          await pause(250, context.signal);
      } catch (error) {
        if (context.signal.aborted) return;
        if (error instanceof Fatal) {
          // A rejected team/key revokes every live link. Keep only manual URLs
          // for removal; their titles resolve to generic unavailable labels.
          context.set("feed", { cursor: "", sessions: {}, seen: [], reviews: {} });
          context.status("error", fatalMessage(error.status, context.name));
          console.error(`Plugin r5d: feed stopped (${error.status})`);
          return;
        }
        context.status(
          "retrying",
          `Unable to read the ${context.name} feed; retrying automatically.`,
        );
        console.error("Plugin r5d: feed request failed; retrying");
        await pause(
          Math.min(30_000, 1000 * 2 ** Math.min(failures++, 5)),
          context.signal,
        );
      }
    }
  },
};
