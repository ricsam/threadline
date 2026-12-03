import { expect, test } from "bun:test";
import {
  dependencyEdgesRefreshKey,
  dependencyEdgesScopeKey,
  reconcileDependencyEdgesSuccess,
  resolveDependencyEdgesSnapshot,
  sameDependencyEdges,
  type DependencyEdge,
  type DependencyEdgesSnapshot,
} from "./use-board-dependency-edges";

const baseUser = { id: "u1", role: "member" as const };
const baseWorkspace = { id: "w1", role: "member" as const, defaultAccess: "full" as const, canManage: false };
const baseProjects = [
  { id: "p1", access: "full" as const, lastIssueUpdatedAt: "2026-11-01T10:00:00.000Z" },
  { id: "p2", access: "read" as const, lastIssueUpdatedAt: "2026-11-01T09:00:00.000Z" },
];
const baseIssues = [
  { id: "1", updatedAt: "2026-11-01T10:00:00.000Z", state: "open" as const, projectId: "p1", rank: 0 },
  { id: "2", updatedAt: "2026-11-01T09:30:00.000Z", state: "open" as const, projectId: "p1", rank: 1 },
];

test("same-scope board/project updates preserve scopeKey so groups do not flash ungrouped while refreshing", () => {
  const scope1 = dependencyEdgesScopeKey({
    enabled: true, workspaceSlug: "ws", user: baseUser, workspace: baseWorkspace, projects: baseProjects,
  });
  const edges: DependencyEdge[] = [{ source: "1", target: "2" }];
  const snapshot: DependencyEdgesSnapshot = { scopeKey: scope1, edges, error: "" };

  // Moving a card updates lastIssueUpdatedAt, issue updatedAt, membershipKey, and revision —
  // all within the same principal/workspace/access scope.
  const updatedProjects = [
    { id: "p1", access: "full" as const, lastIssueUpdatedAt: "2026-11-01T10:05:00.000Z" },
    { id: "p2", access: "read" as const, lastIssueUpdatedAt: "2026-11-01T09:00:00.000Z" },
  ];
  const scope2 = dependencyEdgesScopeKey({
    enabled: true,
    workspaceSlug: "ws",
    user: baseUser,
    workspace: baseWorkspace,
    projects: updatedProjects,
  });
  expect(scope2).toBe(scope1);
  expect(resolveDependencyEdgesSnapshot(snapshot, true, "ws", scope2)?.edges).toBe(edges);

  const refresh1 = dependencyEdgesRefreshKey({
    membershipKey: '["1","2"]', revision: 0, issues: baseIssues, projects: baseProjects,
  });
  const refresh2 = dependencyEdgesRefreshKey({
    membershipKey: '["1","2"]', revision: 1, issues: baseIssues,
    projects: updatedProjects,
  });
  expect(refresh2).not.toBe(refresh1);
});

test("rank-only issue updates (votes) leave both scopeKey and refreshKey unchanged", () => {
  const refresh1 = dependencyEdgesRefreshKey({
    membershipKey: '["1","2"]', revision: 0, issues: baseIssues, projects: baseProjects,
  });
  const votedIssues = baseIssues.map((issue) => issue.id === "1" ? { ...issue, rank: 5 } : issue);
  const refresh2 = dependencyEdgesRefreshKey({
    membershipKey: '["1","2"]', revision: 0, issues: votedIssues, projects: baseProjects,
  });
  expect(refresh2).toBe(refresh1);
});

test("principal, workspace, or project access changes synchronously hide previous edges", () => {
  const scope = dependencyEdgesScopeKey({
    enabled: true, workspaceSlug: "ws", user: baseUser, workspace: baseWorkspace, projects: baseProjects,
  });
  const snapshot: DependencyEdgesSnapshot = { scopeKey: scope, edges: [{ source: "1", target: "2" }], error: "" };

  const revokedProjects = [
    baseProjects[0]!,
    { id: "p2", access: null, lastIssueUpdatedAt: baseProjects[1]!.lastIssueUpdatedAt },
  ];
  const revokedProjectScope = dependencyEdgesScopeKey({
    enabled: true,
    workspaceSlug: "ws",
    user: baseUser,
    workspace: baseWorkspace,
    projects: revokedProjects,
  });
  expect(revokedProjectScope).not.toBe(scope);
  expect(resolveDependencyEdgesSnapshot(snapshot, true, "ws", revokedProjectScope)).toBeNull();

  const otherWorkspaceScope = dependencyEdgesScopeKey({
    enabled: true, workspaceSlug: "other", user: baseUser, workspace: { ...baseWorkspace, id: "w2" }, projects: baseProjects,
  });
  expect(resolveDependencyEdgesSnapshot(snapshot, true, "other", otherWorkspaceScope)).toBeNull();
  expect(resolveDependencyEdgesSnapshot(snapshot, false, "ws", scope)).toBeNull();
});

test("reconciling identical edges preserves snapshot and edges array identity", () => {
  const scope = dependencyEdgesScopeKey({
    enabled: true, workspaceSlug: "ws", user: baseUser, workspace: baseWorkspace, projects: baseProjects,
  });
  const originalEdges: DependencyEdge[] = [{ source: "1", target: "2" }];
  const current: DependencyEdgesSnapshot = { scopeKey: scope, edges: originalEdges, error: "" };

  const unchanged = reconcileDependencyEdgesSuccess(current, scope, [{ source: "1", target: "2" }]);
  expect(unchanged).toBe(current);
  expect(unchanged.edges).toBe(originalEdges);

  const afterError = reconcileDependencyEdgesSuccess({ scopeKey: scope, edges: [], error: "timeout" }, scope, [{ source: "1", target: "2" }]);
  expect(afterError.error).toBe("");
  expect(afterError.edges).toEqual([{ source: "1", target: "2" }]);

  const updated = reconcileDependencyEdgesSuccess(current, scope, [{ source: "1", target: "2" }, { source: "2", target: "3" }]);
  expect(updated).not.toBe(current);
  expect(updated.edges).toEqual([{ source: "1", target: "2" }, { source: "2", target: "3" }]);
  expect(sameDependencyEdges(originalEdges, updated.edges)).toBe(false);
});
