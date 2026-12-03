import { isLabel } from "./hashtag-matches";
import { LANES, type BoardLane } from "./types";

/** Lane display names follow tag syntax, with the board's existing length limit. */
export const isLaneName = (value: string): boolean => value.length <= 60 && isLabel(value);

/** Legacy conversion only. New API writes must pass isLaneName without coercion. */
export function normalizeLaneName(value: string): string {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, 60).replace(/-+$/g, "") || "lane";
}

/** Preserve IDs and resolve effective display-name collisions in definition order. */
export function normalizeBoardLaneNames(customLanes: BoardLane[], laneLabels: Record<string, string> = {}) {
  const used = new Set<string>();
  const unique = (label: string) => {
    const base = normalizeLaneName(label);
    let candidate = base;
    for (let i = 2; used.has(candidate); i++) {
      const suffix = `-${i}`;
      candidate = base.slice(0, 60 - suffix.length).replace(/-+$/g, "") + suffix;
    }
    used.add(candidate);
    return candidate;
  };
  const custom = customLanes.map((lane) => ({ ...lane, label: normalizeLaneName(lane.label) }));
  const labels: Record<string, string> = {};
  for (const lane of [...LANES, ...custom]) {
    const label = unique(laneLabels[lane.value] ?? lane.label);
    const target = custom.find((entry) => entry.value === lane.value);
    if (target && !Object.hasOwn(laneLabels, lane.value)) target.label = label;
    else if (Object.hasOwn(laneLabels, lane.value) || label !== lane.label) labels[lane.value] = label;
  }
  // Keep historical unused override keys stable as well.
  for (const key of Object.keys(laneLabels)) {
    if (![...LANES, ...custom].some((lane) => lane.value === key)) labels[key] = normalizeLaneName(laneLabels[key]!);
  }
  return { customLanes: custom, laneLabels: labels };
}
