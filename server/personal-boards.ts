import type { Database } from "bun:sqlite";
import type { Hono } from "hono";
import type { AppEnv } from "./api-access";
import { registerSavedBoards } from "./saved-boards";
import type { BoardAutomation } from "./board-automation";

export function registerPersonalBoards(app: Hono<AppEnv>, db: Database, json: (c: any) => Promise<unknown>, automation: BoardAutomation) {
  registerSavedBoards(app, db, json, "personal", automation);
}

export function registerWorkspaceBoards(app: Hono<AppEnv>, db: Database, json: (c: any) => Promise<unknown>, automation: BoardAutomation) {
  registerSavedBoards(app, db, json, "workspace", automation);
}
