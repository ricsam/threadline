import { describe, expect, test } from "bun:test";
import { sortLaneByRank } from "./issue-rank";

const card = (issueId: string, lane = "todo") => ({ issueId, lane });
const ranks = (values: Record<string, number>) => (issueId: string) => values[issueId];

describe("sortLaneByRank", () => {
  test("puts the highest rank first, including negative ranks, and keeps equal ranks in board order", () => {
    const cards = [card("a"), card("b"), card("c"), card("d"), card("e")];
    const sorted = sortLaneByRank(cards, "todo", ranks({ a: 0, b: 5, c: -1, d: 5, e: 2 }));
    expect(sorted.map((item) => item.issueId)).toEqual(["b", "d", "e", "a", "c"]);
    expect(cards.map((item) => item.issueId)).toEqual(["a", "b", "c", "d", "e"]);
  });

  test("leaves other lanes and cards of unknown rank exactly where they are", () => {
    const cards = [card("a"), card("x", "done"), card("hidden"), card("b"), card("y", "done"), card("c")];
    const sorted = sortLaneByRank(cards, "todo", ranks({ a: 1, b: 3, c: 2, x: 9, y: 10 }));
    expect(sorted.map((item) => item.issueId)).toEqual(["b", "x", "hidden", "c", "y", "a"]);
  });

  test("an already sorted lane, an empty lane and equal ranks are unchanged", () => {
    const cards = [card("a"), card("b"), card("c")];
    expect(sortLaneByRank(cards, "todo", ranks({ a: 3, b: 2, c: 1 }))).toEqual(cards);
    expect(sortLaneByRank(cards, "todo", ranks({ a: 0, b: 0, c: 0 }))).toEqual(cards);
    expect(sortLaneByRank(cards, "done", ranks({ a: 1, b: 2, c: 3 }))).toEqual(cards);
    expect(sortLaneByRank([], "todo", ranks({}))).toEqual([]);
  });
});
