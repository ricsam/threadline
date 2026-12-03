import type { BoardSettings, Comment, Issue, IssueDetail, IssueHistoryEntry, IssueState, Project, User } from "../shared/types";
import type { IssueDependencies } from "../shared/issue-dependencies";
import type { IssueBacklinks } from "../shared/issue-backlinks";
import type { DeadlineConstraints } from "../shared/issue-deadlines";
import type { ApiKeyInfo } from "../shared/api-access";
import { orderedLanes } from "../shared/board";
import { resolveBoardLane, type LaneDefinition } from "../shared/saved-board-edits";
import { ViewOperationError } from "../shared/view-errors";
import { type Api, CliError, clean, issueTarget } from "./core";

/** The issue object every command prints with --json: all REST fields as the server
 * sends them (so new server fields pass through), plus names next to IDs, project,
 * project-board lane, duplicate target, dependencies and dependents. */
export type Person = { id: string; name: string | null };
export type IssueRef = { id: string; number: number; title: string; state: IssueState; url: string };
export type ProjectRef = { id: string; slug: string; name: string; url: string; archived: boolean };
export type BoardLaneRef = { value: string; label: string; hidden: boolean };
export type IssueObject = Omit<Issue, "commentCount"> & {
  url: string;
  author: Person;
  closedBy: Person | null;
  taggedUsers: Person[];
  project: ProjectRef | null;
  boardLane: BoardLaneRef | null;
  duplicateOf: IssueRef | null;
  dependencies: IssueRef[];
  dependents: IssueRef[];
  /** null when the server does not report it (servers before 0.49.0 in lists). */
  commentCount: number | null;
  /** You may edit it: edit access, and its project is not archived. */
  canEdit: boolean;
};
export type CommentObject = Comment & { author: Person };
export type HistoryObject = IssueHistoryEntry & { actor: Person };
type Index = { issues: Issue[]; boards: Record<string, BoardSettings>; byId: Map<string, Issue>; byNumber: Map<number, Issue>;
  searchComments?: { id: string; issueId: string; body: string }[] };
type Edges = { dependencies: Map<string, string[]>; dependents: Map<string, string[]> };
export type Identity = { user: User; key: ApiKeyInfo | null };

const enc = encodeURIComponent;
const statusOf = (error: unknown) => (error as { status?: unknown } | null)?.status;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** A name as the server turns it into a slug, before the random suffix it adds. */
const slugify = (name: string) => name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** A slug without the suffix of a generated slug: issue-tracker-b4793676 is issue-tracker. */
const shortSlug = (slug: string) => slug.replace(/-[0-9a-f]{8}$/, "");
const projectLabel = (project: Project) => `${project.slug} (${clean(project.name)}${project.archivedAt ? ", archived" : ""})`;

/** The project a reference names: the project with that slug, or else the one project whose
 * name or short slug (its slug without the suffix of a generated slug) it is, ignoring case
 * and punctuation. Names that fit several projects, and references that fit none, are usage
 * errors that list the candidates. */
export function findProject(projects: Project[], reference: string, workspace: string): Project {
  const value = reference.trim().toLowerCase(), key = slugify(value);
  const exact = projects.find((project) => project.slug === value);
  if (exact) return exact;
  const matches = key ? projects.filter((project) => slugify(project.name) === key || shortSlug(project.slug) === key) : [];
  if (matches.length === 1) return matches[0]!;
  if (matches.length) throw new CliError(`${JSON.stringify(reference)} names ${matches.length} projects: ${matches.map(projectLabel).join(", ")}. Use one's slug.`, 2);
  // Suggest projects whose slug or name contains the reference or is part of it, or shares a word with it.
  const words = new Set(key.split("-").filter(Boolean));
  const similar = key ? projects.filter((project) => project.slug.includes(key) || [shortSlug(project.slug), slugify(project.name)].filter(Boolean)
    .some((text) => text.includes(key) || key.includes(text) || text.split("-").some((word) => words.has(word)))) : [];
  throw new CliError(`No project ${JSON.stringify(reference)} in workspace ${workspace}.${similar.length ? ` Did you mean ${similar.slice(0, 5).map(projectLabel).join(", ")}?` : ""} threadline project list shows the projects you can see.`, 2);
}

/** One command's view of the selected workspace. Reads are shared through the API's
 * per-command GET cache, so building objects for many issues costs a few requests. */
export class Model {
  constructor(readonly api: Api, readonly host: string, readonly workspace: string) {}
  issueUrl = (issue: { number: number; workspaceSlug?: string }) => `${this.host}/w/${enc(issue.workspaceSlug || this.workspace)}/issues/${issue.number}`;
  projectUrl = (project: { slug: string; workspaceSlug?: string }) => `${this.host}/w/${enc(project.workspaceSlug || this.workspace)}/projects/${enc(project.slug)}`;
  viewUrl = (id: string) => `${this.host}/w/${enc(this.workspace)}/views/${enc(id)}`;

  async me(): Promise<Identity> { return this.api.request<Identity>("/api/me"); }
  /** Workspace members; empty for a workspace you only discover (names stay null). */
  async users(): Promise<User[]> {
    try { return (await this.api.request<{ users: User[] }>("/api/users")).users; }
    catch (error) { if (statusOf(error) === 404) return []; throw error; }
  }
  async people(): Promise<(id: string) => Person> {
    const names = new Map((await this.users()).map((user) => [user.id, user.name]));
    return (id: string) => ({ id, name: names.get(id) ?? null });
  }
  async projects(): Promise<Project[]> { return (await this.api.request<{ projects: Project[] }>("/api/projects")).projects; }
  /** A project by slug, name or short slug (see findProject); a slug costs one request. */
  async project(reference: string): Promise<Project> {
    const slug = reference.trim().toLowerCase();
    if (SLUG.test(slug)) {
      try { return (await this.api.request<{ project: Project }>(`/api/projects/${enc(slug)}`)).project; }
      catch (error) { if (statusOf(error) !== 404) throw error; }
    }
    return findProject(await this.projects(), reference, this.workspace);
  }
  async board(project: Pick<Project, "slug">): Promise<BoardSettings> {
    return (await this.api.request<{ board: BoardSettings }>(`/api/projects/${enc(project.slug)}/board`)).board;
  }
  /** Every readable issue with its project boards; comment text too when a search needs it
   * (later reads in the same command reuse that response). */
  async index(searchComments = false): Promise<Index> {
    if (searchComments) this.searchComments = true;
    const data = await this.api.request<{ issues: Issue[]; boards?: Record<string, BoardSettings>; searchComments?: Index["searchComments"] }>(
      this.searchComments ? "/api/issues?includeSearchComments=true" : "/api/issues");
    return { issues: data.issues, boards: data.boards ?? {}, searchComments: data.searchComments,
      byId: new Map(data.issues.map((issue) => [issue.id, issue])), byNumber: new Map(data.issues.map((issue) => [issue.number, issue])) };
  }
  private searchComments = false;
  private warned = false;
  /** Every readable dependency edge in one request; empty on servers without the route, and
   * (with a warning) for workspaces whose dependency graph exceeds the server's limits. */
  async edges(): Promise<Edges> {
    let edges: { source: string; target: string }[] = [];
    try { edges = (await this.api.request<{ edges: { source: string; target: string }[] }>("/api/issues/dependency-edges")).edges; }
    catch (error) {
      if (statusOf(error) === 413 && !this.warned) { this.warned = true; console.error("threadline: warning: dependencies are not shown: the workspace's dependency graph exceeds the server's limits."); }
      else if (statusOf(error) !== 404 && statusOf(error) !== 413) throw error;
    }
    const dependencies = new Map<string, string[]>(), dependents = new Map<string, string[]>();
    for (const { source, target } of edges) {
      dependencies.set(source, [...(dependencies.get(source) ?? []), target]);
      dependents.set(target, [...(dependents.get(target) ?? []), source]);
    }
    return { dependencies, dependents };
  }
  async detail(number: string | number): Promise<IssueDetail> { return this.api.request<IssueDetail>(`/api/issues/by-number/${number}`); }

  /** A workspace issue by number, !number or same-origin URL. */
  async issue(raw: string): Promise<IssueDetail> { return this.detail(issueTarget(raw, this.host, this.workspace).number); }
  /** Several targets resolved through one list read, in request order without repeats
   * (a single target is read by its number alone). */
  async issues(raws: string[]): Promise<Issue[]> {
    const numbers = [...new Set(raws.map((raw) => Number(issueTarget(raw, this.host, this.workspace).number)))];
    if (numbers.length === 1) {
      try { return [(await this.detail(numbers[0]!)).issue]; }
      catch (error) { if (statusOf(error) === 404) throw new CliError(`Issue !${numbers[0]} not found or not readable.`, 1); throw error; }
    }
    const index = await this.index();
    return numbers.map((number) => index.byNumber.get(number) ?? (() => { throw new CliError(`Issue !${number} not found or not readable.`, 1); })());
  }

  ref(issue: Pick<Issue, "id" | "number" | "title" | "state">): IssueRef {
    return { id: issue.id, number: issue.number, title: issue.title, state: issue.state, url: this.issueUrl(issue) };
  }
  projectRef(project: Project): ProjectRef {
    return { id: project.id, slug: project.slug, name: project.name, url: this.projectUrl(project), archived: !!project.archivedAt };
  }
  /** The issue's lane on its project board, by stable value and current name. */
  laneOf(board: BoardSettings | undefined, issueId: string): BoardLaneRef | null {
    const value = board?.cards.find((card) => card.issueId === issueId)?.lane;
    if (!board || !value) return null;
    const label = orderedLanes([value], board.customLanes, board.laneLabels)[0]?.label ?? value;
    return { value, label, hidden: !board.lanes.includes(value) };
  }
  private assemble(issue: Issue, parts: {
    person: (id: string) => Person; projects: Project[]; board?: BoardSettings;
    dependencies: IssueRef[]; dependents: IssueRef[]; duplicateOf: IssueRef | null; commentCount?: number;
  }): IssueObject {
    const project = issue.projectId ? parts.projects.find((item) => item.id === issue.projectId) ?? null : null;
    return {
      ...issue,
      url: this.issueUrl(issue),
      author: parts.person(issue.authorId),
      closedBy: issue.closedById ? parts.person(issue.closedById) : null,
      taggedUsers: issue.taggedUserIds.map(parts.person),
      project: project ? this.projectRef(project) : null,
      boardLane: this.laneOf(parts.board, issue.id),
      duplicateOf: parts.duplicateOf,
      dependencies: parts.dependencies,
      dependents: parts.dependents,
      commentCount: issue.commentCount ?? parts.commentCount ?? null,
      canEdit: issue.access === "full" && !project?.archivedAt,
    };
  }
  /** Objects for many issues: one list, one edge and one people read in total. */
  async objects(issues: Issue[]): Promise<IssueObject[]> {
    if (!issues.length) return [];
    const [index, edges, person, projects] = await Promise.all([this.index(), this.edges(), this.people(), this.projects()]);
    const refs = (ids: string[] | undefined) => (ids ?? []).flatMap((id) => {
      const issue = index.byId.get(id);
      return issue ? [this.ref(issue)] : [];
    }).sort((a, b) => a.number - b.number);
    return issues.map((issue) => {
      const duplicate = issue.duplicateOfId ? index.byId.get(issue.duplicateOfId) : undefined;
      return this.assemble(issue, {
        person, projects, board: issue.projectId ? index.boards[issue.projectId] : undefined,
        dependencies: refs(edges.dependencies.get(issue.id)), dependents: refs(edges.dependents.get(issue.id)),
        duplicateOf: duplicate ? this.ref(duplicate) : null,
      });
    });
  }
  /** The object for one issue through its own routes, without reading the whole list. */
  async object(issue: Issue, commentCount?: number): Promise<IssueObject> {
    const [person, projects, relations, duplicate] = await Promise.all([
      this.people(), this.projects(), this.relations(issue),
      issue.duplicateOfId ? this.api.request<{ issue: Issue }>(`/api/issues/${enc(issue.duplicateOfId)}`).then((data) => data.issue, () => undefined) : undefined,
    ]);
    const project = issue.projectId ? projects.find((item) => item.id === issue.projectId) : undefined;
    const board = project ? await this.board(project).catch(() => undefined) : undefined;
    return this.assemble(issue, { person, projects, board, ...relations, duplicateOf: duplicate ? this.ref(duplicate) : null, commentCount });
  }
  private async relations(issue: Issue): Promise<{ dependencies: IssueRef[]; dependents: IssueRef[] }> {
    // Drafts are never part of the dependency graph.
    if (issue.state === "draft") return { dependencies: [], dependents: [] };
    try {
      const data = await this.api.request<IssueDependencies>(`/api/issues/${enc(issue.id)}/dependencies`);
      return { dependencies: data.dependencies.map((ref) => this.ref(ref)), dependents: data.dependents.map((ref) => this.ref(ref)) };
    } catch (error) {
      // Servers without the route, and dependency graphs beyond the server's limits.
      if (statusOf(error) === 404 || statusOf(error) === 413) return { dependencies: [], dependents: [] };
      throw error;
    }
  }

  /** Everything `issue view` shows: the issue object with its references and deadline
   * window, its comments with authors, and the latest history entries. */
  async view(detail: IssueDetail, historyLimit = 10) {
    const id = enc(detail.issue.id);
    const [issue, person, backlinks, constraints, history] = await Promise.all([
      this.object(detail.issue, detail.comments.length),
      this.people(),
      this.api.request<IssueBacklinks>(`/api/issues/${id}/backlinks`).catch((error) => { if (statusOf(error) === 404) return { references: [] }; throw error; }),
      this.api.request<DeadlineConstraints>(`/api/issues/${id}/deadline`).catch((error) => { if (statusOf(error) === 404) return null; throw error; }),
      this.history(detail.issue.id, historyLimit),
    ]);
    return {
      issue: { ...issue, references: backlinks.references.map((ref) => ({ ...this.ref(ref), duplicate: ref.duplicate })), deadlineConstraints: constraints },
      comments: detail.comments.map((comment) => this.comment(comment, person)),
      history: history.entries,
      historyHasMore: history.hasMore,
    };
  }
  comment(comment: Comment, person: (id: string) => Person): CommentObject {
    return { ...comment, issueId: String(comment.issueId), author: person(comment.authorId) };
  }
  async history(issueId: string, limit: number, before?: number) {
    const [person, page] = await Promise.all([this.people(),
      this.api.request<{ history: IssueHistoryEntry[]; hasMore: boolean }>(`/api/issues/${enc(issueId)}/history?limit=${limit}${before === undefined ? "" : `&before=${before}`}`)]);
    return { entries: page.history.map((entry): HistoryObject => ({ ...entry, actor: person(entry.actorId) })), hasMore: page.hasMore };
  }

  /** A person by user ID, email, exact name (case-insensitive, optional @) or `me`. */
  async user(reference: string): Promise<User> {
    const value = reference.replace(/^@/, "").trim();
    if (value === "me") return (await this.me()).user;
    const users = await this.users();
    const matches = UUID.test(value) ? users.filter((user) => user.id === value.toLowerCase())
      : value.includes("@") ? users.filter((user) => user.email.toLowerCase() === value.toLowerCase())
      : users.filter((user) => user.name.toLowerCase() === value.toLowerCase());
    if (matches.length === 1) return matches[0]!;
    throw new CliError(matches.length ? `${JSON.stringify(reference)} names several workspace members; use their email or user ID.` : `No workspace member ${JSON.stringify(reference)}; use a user ID, email or exact name.`, 2);
  }
}

/** A project-board lane by stable value or exact current name (usage error otherwise). */
export function projectLane(board: BoardSettings, reference: string, project: Pick<Project, "slug">, active = true): LaneDefinition {
  try { return resolveBoardLane(board, reference, { active }); }
  catch (error) {
    if (!(error instanceof ViewOperationError)) throw error;
    const lanes = orderedLanes(board.lanes, board.customLanes, board.laneLabels).map((lane) => lane.label === lane.value ? lane.value : `${lane.label} [${lane.value}]`);
    throw new CliError(`${error.message.replace(/on the board/, `on the ${project.slug} board`)}. Lanes of ${project.slug}: ${lanes.join(", ")}.`.replace(/\.\. /, ". "), 2);
  }
}
