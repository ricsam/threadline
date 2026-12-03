import type { BoardCard } from "./types";

/** One vote request may add at most this many up- or downvotes at once. People
 * can vote as often as they like; clients batch quick repeated clicks. */
export const MAX_VOTE_DELTA = 100;

/**
 * Order one lane's cards by rank, highest first. Cards of equal rank keep their
 * relative order. Cards whose rank is unknown, such as issues the caller cannot
 * read, keep their exact slots, and so do the cards of every other lane, so
 * sorting never moves, reveals or depends on cards outside the caller's view.
 */
export function sortLaneByRank<T extends BoardCard>(cards: readonly T[], lane: string, rank: (issueId: string) => number | undefined): T[] {
  const slots = cards.flatMap((card, index) => card.lane === lane && rank(card.issueId) !== undefined ? [index] : []);
  // Array.prototype.sort is stable, which keeps equal ranks in board order.
  const ordered = slots.map((slot) => cards[slot]!).sort((a, b) => rank(b.issueId)! - rank(a.issueId)!);
  const result = [...cards];
  slots.forEach((slot, index) => { result[slot] = ordered[index]!; });
  return result;
}
