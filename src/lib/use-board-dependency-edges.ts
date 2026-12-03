import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Issue, Project, User, Workspace } from "../../shared/types";
import { api, message } from "./api";
import { useWorkspace } from "./workspace";

export type DependencyEdge = { source: string; target: string };
export const emptyDependencyEdges: readonly DependencyEdge[] = [];

export interface DependencyEdgesSnapshot {
  scopeKey: string;
  edges: readonly DependencyEdge[];
  error: string;
}

export function sameDependencyEdges(a: readonly DependencyEdge[], b: readonly DependencyEdge[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i]!.source !== b[i]!.source || a[i]!.target !== b[i]!.target) return false;
  }
  return true;
}

/** Security/identity key: any change here must synchronously hide prior edges. */
export function dependencyEdgesScopeKey(params: {
  enabled: boolean;
  workspaceSlug: string | undefined;
  user: Pick<User, "id" | "role">;
  workspace: Pick<Workspace, "id" | "role" | "defaultAccess" | "canManage"> | null;
  projects: readonly Pick<Project, "id" | "access">[];
}): string {
  return JSON.stringify([
    params.enabled,
    params.workspaceSlug ?? "",
    params.user.id,
    params.user.role,
    params.workspace?.id ?? "",
    params.workspace?.role ?? "",
    params.workspace?.defaultAccess ?? "",
    params.workspace?.canManage ?? false,
    params.projects.map((project) => [project.id, project.access]),
  ]);
}

/** Staleness key within the same security scope: refreshes in background without blanking. */
export function dependencyEdgesRefreshKey(params: {
  membershipKey: string;
  revision: number;
  issues: readonly Pick<Issue, "id" | "updatedAt" | "state" | "projectId">[];
  projects: readonly Pick<Project, "id" | "lastIssueUpdatedAt">[];
}): string {
  const issueFingerprint = params.issues
    .map((issue) => `${issue.id}:${issue.updatedAt}:${issue.state}:${issue.projectId ?? ""}`)
    .join("|");
  const projectUpdatesKey = params.projects
    .map((project) => `${project.id}:${project.lastIssueUpdatedAt ?? ""}`)
    .join("|");
  return JSON.stringify([params.membershipKey, params.revision, issueFingerprint, projectUpdatesKey]);
}

/** Return the visible snapshot only if it matches the active security scope. */
export function resolveDependencyEdgesSnapshot(
  snapshot: DependencyEdgesSnapshot | null,
  enabled: boolean,
  workspaceSlug: string | undefined,
  scopeKey: string,
): DependencyEdgesSnapshot | null {
  return enabled && workspaceSlug && snapshot?.scopeKey === scopeKey ? snapshot : null;
}

/** Apply a successful fetch while preserving array identity when edges are unchanged. */
export function reconcileDependencyEdgesSuccess(
  current: DependencyEdgesSnapshot | null,
  scopeKey: string,
  nextEdges: readonly DependencyEdge[],
): DependencyEdgesSnapshot {
  if (current?.scopeKey === scopeKey && !current.error && sameDependencyEdges(current.edges, nextEdges)) {
    return current;
  }
  const edges = current?.scopeKey === scopeKey && sameDependencyEdges(current.edges, nextEdges)
    ? current.edges
    : nextEdges;
  return { scopeKey, edges, error: "" };
}

/** Presentation data only: never refresh board placement, selection or editor drafts. */
export function useBoardDependencyEdges(
  workspaceSlug: string | undefined,
  enabled: boolean,
  membershipKey: string,
  revision: number,
  issues: readonly Issue[],
) {
  const { user, workspace, projects } = useWorkspace();
  const scopeKey = useMemo(
    () => dependencyEdgesScopeKey({ enabled, workspaceSlug, user, workspace, projects }),
    [enabled, workspaceSlug, user, workspace, projects],
  );
  const refreshKey = useMemo(
    () => dependencyEdgesRefreshKey({ membershipKey, revision, issues, projects }),
    [membershipKey, revision, issues, projects],
  );
  const [snapshot, setSnapshot] = useState<DependencyEdgesSnapshot | null>(null);
  const request = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    if (!enabled || !workspaceSlug) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      const result = await api<{ edges: DependencyEdge[] }>("/api/issues/dependency-edges", {
        headers: { "X-Workspace-Slug": workspaceSlug },
        signal: controller.signal,
      });
      if (!controller.signal.aborted && request.current === controller) {
        setSnapshot((current) => reconcileDependencyEdgesSuccess(current, scopeKey, result.edges));
      }
    } catch (cause) {
      // Unknown relationships must not retain stale groups after a failed read.
      if (!controller.signal.aborted && request.current === controller) {
        setSnapshot({ scopeKey, edges: emptyDependencyEdges, error: message(cause) });
      }
    }
  }, [enabled, workspaceSlug, scopeKey]);
  useEffect(() => {
    setSnapshot((current) => current?.scopeKey === scopeKey ? current : null);
    void load();
    return () => request.current?.abort();
  }, [load, scopeKey, refreshKey]);
  useEffect(() => {
    if (!enabled || !workspaceSlug) return;
    const refreshVisible = () => { if (document.visibilityState === "visible") void load(); };
    const timer = window.setInterval(refreshVisible, 30_000);
    window.addEventListener("focus", refreshVisible);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshVisible);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [enabled, workspaceSlug, load]);
  // Hide stale results synchronously, before effect cleanup, only on a scope/access
  // change. Same-scope refreshes keep the previous edges until the new graph arrives.
  const current = resolveDependencyEdgesSnapshot(snapshot, enabled, workspaceSlug, scopeKey);
  return { edges: current?.edges ?? emptyDependencyEdges, error: current?.error ?? "", retry: load };
}
