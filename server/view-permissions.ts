import type { Database } from "bun:sqlite";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { ViewPermissions, ViewSummary } from "../shared/views";

export const viewPermissionFields = {
  viewScope: z.enum(["all", "selected"]).optional(),
  viewPermission: z.enum(["read", "write"]).optional(),
  viewIds: z.array(z.string().min(1).max(200)).max(1000)
    .refine(ids => new Set(ids).size === ids.length).optional(),
};
/** Treat the three fields as one atomic setting; omission preserves existing grants. */
export function completeViewPermissions(input: Partial<ViewPermissions>) {
  const count = [input.viewScope, input.viewPermission, input.viewIds].filter(value => value !== undefined).length;
  return count === 0 || count === 3 && (input.viewScope !== "all" || input.viewIds!.length === 0);
}
export const defaultViewPermissions: ViewPermissions = { viewScope: "selected", viewPermission: "read", viewIds: [] };
export type StoredViewPermissions = Omit<ViewPermissions, "viewIds"> & { viewIds: string };

export function sharedViewChoices(db: Database, workspaceId: string) {
  return db.query("SELECT id,name,kind,workspaceId FROM views WHERE workspaceId=? AND visibility='workspace' ORDER BY name,id")
    .all(workspaceId) as { id: string; name: string; kind: ViewSummary["kind"]; workspaceId: string }[];
}
export function readViewPermissions(db: Database, workspaceId: string, row: StoredViewPermissions): ViewPermissions {
  const sharedIds = new Set(sharedViewChoices(db, workspaceId).map(view => view.id));
  return { viewScope: row.viewScope, viewPermission: row.viewPermission,
    viewIds: row.viewScope === "all" ? [] : (JSON.parse(row.viewIds) as string[]).filter(id => sharedIds.has(id)) };
}
export function validateViewPermissions(db: Database, workspaceId: string, input: ViewPermissions) {
  for (const id of input.viewIds) {
    if (!db.query("SELECT 1 FROM views WHERE id=? AND workspaceId=? AND visibility='workspace'").get(id, workspaceId))
      throw new HTTPException(400, { message: "Unknown workspace-shared view" });
  }
}
export function saveMemberViewPermissions(db: Database, workspaceId: string, userId: string, input: ViewPermissions) {
  validateViewPermissions(db, workspaceId, input);
  db.query("UPDATE workspace_members SET viewScope=?,viewPermission=?,viewIds=? WHERE workspaceId=? AND userId=?")
    .run(input.viewScope, input.viewPermission, JSON.stringify(input.viewIds), workspaceId, userId);
}
