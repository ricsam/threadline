import { isDeepStrictEqual } from "node:util";
import type { Database } from "bun:sqlite";
import type { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "./api-access";
import { LANES, type BoardCard, type BoardProjectMove, type SavedBoard, type User } from "../shared/types";
import { isLaneName } from "../shared/lane-names";
import { boardProjectSyncs, mapBoardProjectSyncs, mirroredLaneConflicts, mirroredLanes, withoutMirroredProjectMoves } from "../shared/board-project-sync";
import { defaultIssueFilters, issueFilterValues } from "../shared/issue-filters";
import { issueFiltersField } from "./issue-filters";
import { issueAccessParams, visibleIssueSql, workspaceIdFor, projectAccess } from "./project-access";
import { laneTriggersField, projectSyncField, projectBoardSettings, type BoardAutomation, type AutomationContext } from "./board-automation";
import { viewAccess, type ViewRow } from "./view-access";

const fail = (status: 400 | 403 | 404 | 409 | 413, message: string): never => { throw new HTTPException(status, { message }); };
const lane = z.string().min(1).max(100);
const laneList = z.array(lane).max(LANES.length + 30).refine((v) => new Set(v).size === v.length);
const fields = z.object({
  name: z.string().trim().min(1).max(100),
  laneTriggers: laneTriggersField,
  projectSync: projectSyncField,
  filters: issueFiltersField(),
  search: z.string().max(1000),
  lanes: laneList.min(1),
  customLanes: z.array(z.object({
    value: z.string().regex(/^custom_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
    label: z.string().min(1).max(60),
  }).strict()).max(30),
  laneLabels: z.record(lane, z.string().min(1).max(60)).refine((labels) => Object.keys(labels).length <= LANES.length + 30),
  cards: z.array(z.object({ issueId: z.string().regex(/^[1-9][0-9]*$/).max(16).refine((v) => Number.isSafeInteger(Number(v))), lane }).strict()).max(10000)
    .refine((cards) => new Set(cards.map((c) => c.issueId)).size === cards.length),
  collapsedLanes: laneList,
  hiddenLanes: laneList,
}).strict();
const createFields = fields.partial().required({ name: true });
const patchFields = fields.partial().extend({ revision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER) }).strict();
type Board = SavedBoard & { userId?: string };
type Row = ViewRow;
export const defaultSavedBoardConfig = () => ({ filters: defaultIssueFilters, search: "", lanes: LANES.map((l) => l.value), customLanes: [], laneLabels: {}, collapsedLanes: [], hiddenLanes: [] });
/** Mirrored lanes move issues on project boards themselves. Configuration saved before that
 * policy (or inherited by a save that changes only the sync mapping) is superseded rather
 * than rejected: such lanes drop project-board moves from their actions. */
function supersedeProjectMoves<T extends Pick<SavedBoard, "laneTriggers" | "projectSync">>(board: T): T {
  const { laneTriggers, changes } = withoutMirroredProjectMoves(board.laneTriggers, board.projectSync);
  return changes.length ? { ...board, laneTriggers } : board;
}

/** Only fixed internal identifiers are interpolated; request values are always bound. */
export function registerSavedBoards(app: Hono<AppEnv>, db: Database, json: (c: any) => Promise<unknown>, ownership: "personal" | "workspace" | "view", automation: BoardAutomation) {
  const personal = ownership === "personal", unified = ownership === "view";
  const path = personal ? "/api/me/boards" : "/api/workspace-boards";
  const detailPath = unified ? "/api/views/:id/board" : `${path}/:id`;
  const table = "views", cardTable = "view_board_cards", syncTable = "view_board_synced_cards";
  const access = projectAccess(db), views = viewAccess(db);
  const readable = (issueId: string, user: User) => !!db.query(`SELECT 1 FROM issues i WHERE i.id=? AND ${visibleIssueSql}`).get(issueId, ...issueAccessParams(user));
  const requireRow = (id: string, user: User, permission: "read" | "write" | "manage" = "read") => {
    const row = views.requireView(id, user, permission, "board");
    if (!unified && row.visibility !== (personal ? "private" : "workspace")) fail(404, "Board not found");
    return row;
  };
  const serialize = (row: Row, user: User): Board => {
    const { config, kind, visibility, ownerId, legacyCanvasUserId, ...base } = row;
    const settings = supersedeProjectMoves(JSON.parse(config) as SavedBoard);
    const readableSources = boardProjectSyncs(settings.projectSync).filter((sync) => access.canRead(sync.projectId, user)).map((sync) => sync.projectId);
    // Only currently configured, readable sources can overlay a manual card.
    // A retained inaccessible cache must neither leak nor hide manual fallback.
    const cards = db.query(`WITH synced AS (
      SELECT s.* FROM ${syncTable} s JOIN issues i ON i.id=s.issueId
      WHERE s.boardId=? AND i.projectId IN (${readableSources.map(() => "?").join(",") || "NULL"}) AND i.isDraft=0
    ) SELECT CAST(b.issueId AS TEXT) AS issueId,b.lane FROM (
      SELECT c.issueId,c.lane,c.position FROM ${cardTable} c WHERE c.boardId=?
        AND NOT EXISTS(SELECT 1 FROM synced s WHERE s.issueId=c.issueId)
      UNION ALL SELECT issueId,lane,position FROM synced
    ) b JOIN issues i ON i.id=b.issueId WHERE ${visibleIssueSql} ORDER BY b.position,b.issueId`)
      .all(row.id, ...readableSources, row.id, ...issueAccessParams(user)) as BoardCard[];
    return { ...base, ...settings, ...(visibility === "private" ? { userId: ownerId! } : {}), cards };
  };
  const validate = (board: Board, user: User, old?: Board) => {
    // Preserve unchanged legacy names, but never introduce new numeric labels.
    for (const lane of board.customLanes) {
      if (lane.label !== old?.customLanes.find((previous) => previous.value === lane.value)?.label && !isLaneName(lane.label))
        fail(400, "Invalid lane name: start with a lowercase letter");
    }
    for (const [id, label] of Object.entries(board.laneLabels ?? {})) {
      if (label !== old?.laneLabels?.[id] && !isLaneName(label)) fail(400, "Invalid lane name: start with a lowercase letter");
    }
    const definitions = [...LANES, ...board.customLanes];
    const known = new Set(definitions.map((d) => d.value));
    if (known.size !== definitions.length || [...board.lanes, ...board.hiddenLanes, ...board.collapsedLanes, ...Object.keys(board.laneLabels ?? {}), ...board.cards.map((c) => c.lane)].some((l) => !known.has(l))) fail(400, "Unknown or duplicate lane");
    const labels = definitions.map((d) => (board.laneLabels?.[d.value] ?? d.label).toLowerCase());
    if (new Set(labels).size !== labels.length) fail(400, "Duplicate lane label");
    for (const card of board.cards) if (!readable(card.issueId, user)) fail(404, "Issue not found");
    // Existing configuration may refer to projects/attachments this shared
    // editor cannot access. Unchanged round trips must not require those rights;
    // actual lane entry still validates every issue and action at execution.
    // Superseding project moves on newly mirrored lanes only removes or narrows
    // existing actions, so that alone introduces nothing to validate either.
    const inherited = old && withoutMirroredProjectMoves(old.laneTriggers, board.projectSync).laneTriggers;
    if (!old || !isDeepStrictEqual(board.laneTriggers ?? {}, inherited ?? {})
      || !isDeepStrictEqual(board.lanes, old.lanes) || !isDeepStrictEqual(board.laneLabels ?? {}, old.laneLabels ?? {})
      || !isDeepStrictEqual(board.customLanes, old.customLanes)) automation.validateConfig(board, user, "saved");
    // Structural, so it needs no project access: explicit actions on a mirrored lane
    // could only contradict the project lane that lane already moves its issues to.
    const conflict = mirroredLaneConflicts(board.laneTriggers, board.projectSync)[0];
    if (conflict) {
      const label = board.laneLabels?.[conflict.lane] ?? [...LANES, ...board.customLanes].find((lane) => lane.value === conflict.lane)?.label ?? conflict.lane;
      fail(400, `Lane "${label}" mirrors project-board lanes through project sync and already moves entering issues on their project boards; remove its moveToProject actions and limit moveRelated to this board (scope current)`);
    }
  };
  // Shared project filters must not reference another workspace. Existing local
  // filters can remain when project access is revoked; they grant no issue access.
  const validateReferences = (filters: SavedBoard["filters"] | undefined, user: User) => {
    if (!filters) return;
    for (const condition of filters.conditions) {
      if (condition.field !== "project") continue;
      for (const id of issueFilterValues(condition)) if (id !== "none" && !db.query("SELECT 1 FROM projects WHERE id=? AND workspaceId=?").get(id, workspaceIdFor(user))) fail(404, "Project not found");
    }
  };
  const normalizeCards = (board: Board, removed = new Set<string>()) => {
    const known = new Set([...LANES, ...board.customLanes].map((lane) => lane.value));
    const displaced = (lane: string) => removed.has(lane) || known.has(lane) && !board.lanes.includes(lane);
    // Keep unrelated unknown IDs intact so validation rejects them.
    board.cards = [
      ...board.cards.filter((card) => !displaced(card.lane)),
      ...board.cards.filter((card) => displaced(card.lane)).map((card) => ({ ...card, lane: board.lanes[0]! })),
    ];
  };
  // Manual and synced rows share one position space: the board's own card order.
  // Appending goes after every card of the lane, whichever table holds it.
  const laneEnd = (id: string, lane: string) => (db.query(`SELECT COALESCE(MAX(position),-1)+1 AS position FROM (
    SELECT position FROM ${cardTable} WHERE boardId=? AND lane=? UNION ALL SELECT position FROM ${syncTable} WHERE boardId=? AND lane=?)`)
    .get(id, lane, id, lane) as { position: number }).position;
  const relocateInactive = (id: string, activeLanes: Set<string>, destination: string) => {
    const displaced = (db.query(`SELECT issueId,lane FROM ${cardTable} WHERE boardId=? ORDER BY position,issueId`)
      .all(id) as { issueId: number; lane: string }[]).filter((card) => !activeLanes.has(card.lane));
    let position = laneEnd(id, destination);
    for (const card of displaced) db.query(`UPDATE ${cardTable} SET lane=?,position=? WHERE boardId=? AND issueId=?`)
      .run(destination, position++, id, card.issueId);
  };
  const save = (board: Board, user: User, replaceCards = true, old?: Board) => {
    const { id, userId, workspaceId, name, revision, createdAt, updatedAt, cards, ...config } = board;
    db.query(`UPDATE ${table} SET name=?,config=?,revision=?,updatedAt=? WHERE id=?`)
      .run(name, JSON.stringify(config), revision, updatedAt, id);
    if (replaceCards) {
      const previousManual = new Map((db.query(`SELECT CAST(issueId AS TEXT) AS issueId,lane,position FROM ${cardTable} WHERE boardId=?`).all(id) as (BoardCard & { position: number })[]).map((c) => [c.issueId, c]));
      const synced = new Map((db.query(`SELECT CAST(issueId AS TEXT) AS issueId,lane,position FROM ${syncTable} WHERE boardId=?`).all(id) as (BoardCard & { position: number })[]).map((c) => [c.issueId, c]));
      // Replace only the editor's visible subset; never erase another member's
      // inaccessible issue/draft placements. Active destination order is retained.
      db.query(`DELETE FROM ${cardTable} WHERE boardId=? AND issueId IN
        (SELECT i.id FROM issues i WHERE ${visibleIssueSql})`).run(id, ...issueAccessParams(user));
      cards.forEach((card, position) => {
        const prior = previousManual.get(card.issueId);
        const previous = old?.cards.find((c) => c.issueId === card.issueId);
        const sync = synced.get(card.issueId);
        const unchangedSync = sync !== undefined && previous && (previous.lane === card.lane
          || !board.lanes.includes(previous.lane) && card.lane === board.lanes[0]);
        // A full visible-subset round trip (including automatic fallback after
        // lane deletion) must not adopt sync-only memberships. Order within a lane
        // belongs to this board, though: a reordered synced card keeps its new
        // position here, independently of its project card, and pulls retain it.
        if (unchangedSync) {
          if (sync.lane === card.lane && sync.position !== position) db.query(`UPDATE ${syncTable} SET position=? WHERE boardId=? AND issueId=?`).run(position, id, card.issueId);
          if (prior) db.query(`INSERT INTO ${cardTable} VALUES (?,?,?,?)`).run(id, card.issueId, prior.lane, prior.lane === card.lane ? position : prior.position);
        } else db.query(`INSERT INTO ${cardTable} VALUES (?,?,?,?)`).run(id, card.issueId, card.lane, position);
      });
    }
    // Saved views already render inactive placements in the fallback. Persist
    // that normalization even for inaccessible legacy rows, without exposing IDs.
    relocateInactive(id, new Set(board.lanes), board.lanes[0]!);
  };
  const validateSync = (board: Board, user: User, old?: Board, removed = new Set<string>()) => {
    const previous = new Map(boardProjectSyncs(old?.projectSync).map((sync) => [sync.projectId, sync]));
    for (const sync of boardProjectSyncs(board.projectSync)) {
      if (Object.values(sync.laneMapping).some((to) => !board.lanes.includes(to))) fail(400, "Sync mapping requires active source and destination lanes");
      // Compare sources individually, not the enclosing object/array: editing a
      // readable source or converting a legacy object must preserve unavailable
      // sources on a shared board. Removing sources needs no project permission.
      const prior = previous.get(sync.projectId);
      const cleanedPrior = prior && { ...prior, laneMapping: Object.fromEntries(Object.entries(prior.laneMapping).filter(([, to]) => !removed.has(to))) };
      // A full-config client can explicitly submit the same destination-deletion
      // cleanup that an omitted projectSync receives below, even for a hidden
      // source. Other removals/changes within a source still need project access.
      if (isDeepStrictEqual(sync, prior) || isDeepStrictEqual(sync, cleanedPrior)) continue;
      access.requireRead(sync.projectId, user);
      const source = projectBoardSettings(db, sync.projectId);
      if (Object.keys(sync.laneMapping).some((from) => !source.lanes.includes(from))) fail(400, "Sync mapping requires active source and destination lanes");
    }
  };
  // Synced provenance is a separate overlay, never a replacement of manual
  // membership. This is an internal read of source placements; issue ACLs are
  // applied when serializing, so a shared board cannot leak cards or oscillate
  // when members have different permissions. No issue/history/plugin writes.
  // Pulls copy membership and lanes only: the order within a lane is this
  // board's own, so project-board reorders never reorder it or bump revisions.
  const reconcile = (row: Row, user: User, bump = true): Row => {
    const config = JSON.parse(row.config) as Board;
    type SyncedCard = BoardCard & { position: number };
    // board_issues has a composite FK to issues(projectId,id); a project card
    // can only belong to its issue's own project. That same current project
    // attributes retained cache rows without adding a second source-id column.
    const current = db.query(`SELECT CAST(s.issueId AS TEXT) AS issueId,s.lane,s.position,i.projectId FROM ${syncTable} s
      JOIN issues i ON i.id=s.issueId WHERE s.boardId=? ORDER BY s.position,i.number`).all(row.id) as (SyncedCard & { projectId: string | null })[];
    const cached = new Map(current.map((card) => [card.issueId, card]));
    const manual = new Map((db.query(`SELECT CAST(issueId AS TEXT) AS issueId,lane,position FROM ${cardTable} WHERE boardId=?`)
      .all(row.id) as SyncedCard[]).map((card) => [card.issueId, card]));
    // A card keeps its position while it stays in its lane. One that newly enters a
    // lane takes its manual placement there, such as the drop position of a move its
    // mirrored project card just followed; otherwise it is appended in source order.
    let end = (db.query(`SELECT COALESCE(MAX(position),-1)+1 AS position FROM (
      SELECT position FROM ${cardTable} WHERE boardId=? UNION ALL SELECT position FROM ${syncTable} WHERE boardId=?)`)
      .get(row.id, row.id) as { position: number }).position;
    const place = (card: BoardCard) => {
      const previous = cached.get(card.issueId), placed = manual.get(card.issueId);
      return previous?.lane === card.lane ? previous.position : placed?.lane === card.lane ? placed.position : end++;
    };
    const expected: SyncedCard[] = [];
    let sourceCount = 0;
    boardProjectSyncs(config.projectSync).forEach((sync) => {
      let cards: BoardCard[];
      if (access.canRead(sync.projectId, user)) {
        const source = projectBoardSettings(db, sync.projectId);
        const sourceCards = db.query(`SELECT CAST(b.issueId AS TEXT) AS issueId,b.lane FROM board_issues b
          JOIN issues i ON i.id=b.issueId WHERE b.projectId=? AND i.projectId=b.projectId AND i.isDraft=0 AND i.workspaceId=?
          ORDER BY b.position,i.number LIMIT ?`).all(sync.projectId, row.workspaceId, 10001 - sourceCount) as BoardCard[];
        sourceCount += sourceCards.length;
        cards = sourceCards
          .filter((card) => source.lanes.includes(card.lane) && Object.hasOwn(sync.laneMapping, card.lane) && config.lanes.includes(sync.laneMapping[card.lane]!))
          .map((card) => ({ ...card, lane: sync.laneMapping[card.lane]! }));
      } else {
        // Preserve only this still-configured source's cache; an unavailable
        // source cannot block another source's refresh or erase its provenance.
        const destinations = new Set(Object.values(sync.laneMapping));
        cards = current.filter((card) => card.projectId === sync.projectId && config.lanes.includes(card.lane) && destinations.has(card.lane));
        sourceCount += cards.length;
      }
      if (sourceCount > 10000) fail(413, "Project sync exceeds 10000 source cards across configured projects");
      // Project storage positions only order new arrivals; they are never copied.
      for (const card of cards) expected.push({ issueId: card.issueId, lane: card.lane, position: place(card) });
    });
    const byId = (cards: SyncedCard[]) => cards.map(({ issueId, lane, position }) => ({ issueId, lane, position })).sort((a, b) => Number(a.issueId) - Number(b.issueId));
    if (JSON.stringify(byId(current)) === JSON.stringify(byId(expected))) return row;
    db.query(`DELETE FROM ${syncTable} WHERE boardId=?`).run(row.id);
    for (const card of expected) db.query(`INSERT INTO ${syncTable} VALUES (?,?,?,?)`).run(row.id, card.issueId, card.lane, card.position);
    if (bump) db.query(`UPDATE ${table} SET revision=revision+1,updatedAt=? WHERE id=?`).run(new Date().toISOString(), row.id);
    return requireRow(row.id, user);
  };
  const refresh = (id: string, user: User) => db.transaction(() => reconcile(requireRow(id, user), user)).immediate();
  const enter = (ctx: AutomationContext, board: Board, entries: BoardCard[]): BoardProjectMove[] => ctx.enter({ kind: "saved", id: board.id, settings: board,
    mirrors: mirroredLanes(board.projectSync),
    moveCurrent: (issueId, lane) => {
      db.query(`INSERT INTO ${cardTable} VALUES (?,?,?,?) ON CONFLICT(boardId,issueId) DO UPDATE SET lane=excluded.lane,position=excluded.position WHERE ${cardTable}.lane!=excluded.lane`).run(board.id, issueId, lane, laneEnd(board.id, lane));
    },
  }, entries);
  if (!unified) app.get(path, (c) => {
    const user = c.get("user");
    return c.json({ boards: db.transaction(() => {
      views.member(user);
      const rows = db.query(`SELECT * FROM ${table} WHERE workspaceId=? AND kind='board' AND visibility=? ORDER BY createdAt,id`)
        .all(workspaceIdFor(user), personal ? "private" : "workspace") as Row[];
      return rows.filter((r) => views.summary(r, user)).map((r) => serialize(reconcile(r, user), user));
    }).immediate() });
  });
  if (!unified) app.post(path, async (c) => {
    const input = createFields.parse(await json(c)), user = c.get("user");
    views.requireCreate(user, personal ? "private" : "workspace");
    const result = automation.transaction(user, [], (ctx) => {
      const row = views.create(user, { name: input.name, kind: "board", visibility: personal ? "private" : "workspace", config: defaultSavedBoardConfig() });
      const board: Board = { ...serialize(row, user), ...input };
      // Explicit placements must target active lanes, not silently normalize a typo.
      if (input.cards?.some((card) => !board.lanes.includes(card.lane))) fail(400, "Destination lane is inactive");
      normalizeCards(board);
      validate(board, user);
      validateSync(board, user);
      validateReferences(input.filters, user);
      save(board, user);
      const projectMoves = enter(ctx, board, input.cards ?? []);
      return { board: serialize(reconcile(requireRow(board.id, user), user, false), user), projectMoves };
    });
    return c.json(result, 201);
  });
  app.get(detailPath, (c) => c.json({ board: serialize(refresh(c.req.param("id")!, c.get("user")), c.get("user")) }));
  app.patch(detailPath, async (c) => {
    // Resolve scope before parsing to keep foreign/missing IDs indistinguishable.
    requireRow(c.req.param("id")!, c.get("user"), "write");
    const input = patchFields.parse(await json(c)), user = c.get("user");
    // Reconciliation commits BEFORE the revision guard. A stale editor cannot
    // resurrect removed source memberships by overwriting a newer pulled view.
    requireRow(c.req.param("id")!, user, "write");
    refresh(c.req.param("id")!, user);
    const result = automation.transaction(user, [], (ctx) => {
      // Check the source again under the write lock: another server process may
      // have changed project placements since the committed preflight refresh.
      const old = serialize(reconcile(requireRow(c.req.param("id")!, user, "write"), user), user);
      if (input.name !== undefined && input.name !== old.name) requireRow(old.id, user, "manage");
      if (input.revision !== old.revision) fail(409, "Board revision conflict");
      let board = { ...old, ...input, revision: old.revision + 1, updatedAt: new Date().toISOString() };
      const removed = new Set([
        ...old.lanes.filter((lane) => !board.lanes.includes(lane)),
        ...old.customLanes.filter((lane) => !board.customLanes.some((next) => next.value === lane.value)).map((lane) => lane.value),
      ]);
      if (board.lanes.some((lane) => removed.has(lane))) fail(400, "Deleted lane is still active");
      // Normalize before validation, including config-only updates that inherited
      // cards from the old board. Unknown IDs unrelated to removal still fail.
      board.laneLabels = Object.fromEntries(Object.entries(board.laneLabels ?? {}).filter(([lane]) => !removed.has(lane)));
      if (input.laneTriggers === undefined) board.laneTriggers = Object.fromEntries(Object.entries(board.laneTriggers ?? {}).filter(([lane]) => !removed.has(lane)));
      if (input.projectSync === undefined && board.projectSync) board.projectSync = mapBoardProjectSyncs(board.projectSync, (sync) => ({
        ...sync, laneMapping: Object.fromEntries(Object.entries(sync.laneMapping).filter(([, lane]) => !removed.has(lane))),
      }));
      board.hiddenLanes = board.hiddenLanes.filter((lane) => !removed.has(lane));
      board.collapsedLanes = board.collapsedLanes.filter((lane) => !removed.has(lane));
      // Explicit actions are validated as submitted; inherited ones follow the mapping.
      if (input.laneTriggers === undefined) board = supersedeProjectMoves(board);
      const inheritedInactive = input.cards === undefined
        ? [...LANES, ...old.customLanes].filter((lane) => !old.lanes.includes(lane.value)).map((lane) => lane.value)
        : [];
      if (input.cards?.some((card) => !board.lanes.includes(card.lane) && !removed.has(card.lane))) fail(400, "Destination lane is inactive");
      const entries = (input.cards ?? []).filter((card) => board.lanes.includes(card.lane) && !removed.has(card.lane)
        && !old.cards.some((previous) => previous.issueId === card.issueId && (previous.lane === card.lane || removed.has(previous.lane))));
      normalizeCards(board, new Set([...removed, ...inheritedInactive]));
      validate(board, user, old);
      if (input.projectSync !== undefined) validateSync(board, user, old, removed);
      validateReferences(input.filters, user);
      // Normalize legacy retained rows against the OLD layout before replacing
      // the visible subset. Explicit cards may intentionally target a newly
      // added lane and are inserted afterwards; inaccessible rows cannot revive.
      relocateInactive(board.id, new Set(old.lanes), board.lanes[0]!);
      save(board, user, input.cards !== undefined, old);
      const projectMoves = enter(ctx, board, entries);
      return { board: serialize(reconcile(requireRow(board.id, user), user, false), user), projectMoves };
    });
    return c.json(result);
  });
  if (!unified) app.delete(detailPath, (c) => {
    db.transaction(() => {
      const board = requireRow(c.req.param("id")!, c.get("user"), "manage");
      db.query(`DELETE FROM ${table} WHERE id=?`).run(board.id);
    }).immediate();
    return c.json({ ok: true });
  });
}
