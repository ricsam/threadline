import type { IssueFilter, IssueFilterGroup } from "./issue-filters";

/** A clicked tag either requires (`Tags is #tag`) or excludes (`Tags is not #tag`) that tag. */
export type TagFilterMode = "include" | "exclude";

/** What a table or board passes to its tags: the active modes and, while filters are editable, a toggle. */
export interface TagFilterControls {
  modes: ReadonlyMap<string, TagFilterMode>;
  onToggle?: (tag: string, mode: TagFilterMode) => void;
}

const tagValue = (tag: string) => `label:${tag}`;
/** Tag clicks own only single-value Tags conditions; multi-value conditions stay builder-managed. */
const tagCondition = (filter: IssueFilter) => filter.field === "labels" && (filter.operator === "is" || filter.operator === "isNot")
  && filter.value.startsWith("label:") && filter.value.length > 6;

/** A single-value Tags condition's mode, shared by highlighted tags and their filter chips. */
export function tagFilterMode(filter: IssueFilter): TagFilterMode | null {
  return tagCondition(filter) ? filter.operator === "is" ? "include" : "exclude" : null;
}

/** The mode of each tag's first single-value condition, used to highlight tags. */
export function tagFilterModes(filters: IssueFilterGroup): ReadonlyMap<string, TagFilterMode> {
  const modes = new Map<string, TagFilterMode>();
  for (const filter of filters.conditions) {
    const mode = tagFilterMode(filter), tag = filter.value.slice(6);
    if (mode && !modes.has(tag)) modes.set(tag, mode);
  }
  return modes;
}

/** The condition that a tag click created or switched, for moving focus to its chip. */
export function tagFilterId(filters: IssueFilterGroup, tag: string) {
  return filters.conditions.find((filter) => tagCondition(filter) && filter.value === tagValue(tag))?.id ?? null;
}

/**
 * A click filters by a tag and a Cmd/Ctrl-click excludes it. Clicking a highlighted tag removes
 * its filter, and Cmd/Ctrl-click removes an exclusion or turns a filter into one. Other conditions
 * and the bar's AND/OR choice are kept, so several clicked tags combine with AND by default.
 */
export function toggleTagFilter(filters: IssueFilterGroup, tag: string, click: TagFilterMode, id: () => string = () => crypto.randomUUID()): IssueFilterGroup {
  const current = tagFilterModes(filters).get(tag);
  const next = click === "include" ? current ? null : "include" : current === "exclude" ? null : "exclude";
  const owned = (filter: IssueFilter) => tagCondition(filter) && filter.value === tagValue(tag);
  if (!next) return { ...filters, conditions: filters.conditions.filter((filter) => !owned(filter)) };
  const operator = next === "include" ? "is" : "isNot";
  let replaced = false;
  // Switch the tag's first condition in place, keeping its chip position; drop duplicates.
  const conditions = filters.conditions.flatMap((filter): IssueFilter[] => {
    if (!owned(filter)) return [filter];
    if (replaced) return [];
    replaced = true;
    return [{ ...filter, operator }];
  });
  if (!replaced) conditions.push({ id: id(), field: "labels", operator, value: tagValue(tag) });
  return { ...filters, conditions };
}

export function tagFilterControls(filters: IssueFilterGroup, apply?: (filters: IssueFilterGroup) => void): TagFilterControls {
  return { modes: tagFilterModes(filters), onToggle: apply && ((tag, mode) => apply(toggleTagFilter(filters, tag, mode))) };
}

/** Cmd on Apple platforms and Ctrl elsewhere excludes. macOS reserves Ctrl-click for context menus. */
export const tagClickMode = (event: { metaKey: boolean; ctrlKey: boolean }): TagFilterMode =>
  event.metaKey || event.ctrlKey ? "exclude" : "include";
