import type { BoardCard } from "../../shared/types";

export interface BoardDependencyEdge { source: string; target: string }

/**
 * Group displayed same-lane ancestors/descendants, never importing cards.
 * Readable off-board/filtered/other-lane nodes may connect a transitive path,
 * but an absent common parent or child alone must not group siblings/co-parents.
 * Cycles and shared descendants form one frame, with each card appearing once.
 */
export function boardIssueGroups(cards: readonly BoardCard[], edges: readonly BoardDependencyEdge[]): Map<string, BoardCard[][]> {
  const outgoing = new Map<string, string[]>(), incoming = new Map<string, string[]>();
  for (const { source, target } of edges) {
    if (!outgoing.has(source)) outgoing.set(source, []);
    if (!incoming.has(target)) incoming.set(target, []);
    outgoing.get(source)!.push(target);
    incoming.get(target)!.push(source);
  }
  const reachable = (roots: string[], adjacency: Map<string, string[]>) => {
    const found = new Set(roots), queue = [...roots];
    for (let at = 0; at < queue.length; at++) {
      for (const next of adjacency.get(queue[at]!) ?? []) {
        if (!found.has(next)) { found.add(next); queue.push(next); }
      }
    }
    return found;
  };
  const lanes = new Map<string, BoardCard[]>();
  for (const card of cards) {
    if (!lanes.has(card.lane)) lanes.set(card.lane, []);
    lanes.get(card.lane)!.push(card);
  }
  return new Map([...lanes].map(([lane, members]) => {
    if (members.length < 2) return [lane, [members]];
    const ids = members.map(card => card.issueId);
    const forward = reachable(ids, outgoing), backward = reachable(ids, incoming);
    // Only paths starting AND ending at displayed cards can join a group. This
    // avoids a separate full graph walk per card: O(lanes * (nodes + edges)).
    const parents = new Map([...forward].filter(id => backward.has(id)).map(id => [id, id]));
    const root = (id: string): string => {
      let next = id;
      while (parents.get(next)! !== next) next = parents.get(next)!;
      while (id !== next) { const parent = parents.get(id)!; parents.set(id, next); id = parent; }
      return next;
    };
    for (const { source, target } of edges) {
      if (parents.has(source) && parents.has(target)) parents.set(root(target), root(source));
    }
    const groups = new Map<string, BoardCard[]>();
    for (const card of members) {
      const key = root(card.issueId);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(card);
    }
    // First member anchors each frame; member and unrelated-card order is stable.
    return [lane, [...groups.values()]];
  }));
}
