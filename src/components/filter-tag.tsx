import { tagClickMode, type TagFilterMode } from "../lib/tag-filters";
import "./filter-tag.css";

const excludeClick = () => /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘-click" : "Ctrl+click";

export function tagFilterHint(tag: string, mode: TagFilterMode | undefined) {
  if (mode === "include") return `Filtering by #${tag}. Click to remove this filter, or ${excludeClick()} to exclude #${tag} instead.`;
  if (mode === "exclude") return `Excluding #${tag}. Click to remove this filter.`;
  return `Click to filter by #${tag}, or ${excludeClick()} to exclude it.`;
}

/**
 * An issue's label tag, highlighted while a Tags filter includes or excludes it.
 * With onToggle it is a button. Card tags live inside their card link, where a button
 * is not allowed: `delegated` marks them for the card's own click handler instead.
 */
export function FilterTag({ tag, mode, onToggle, delegated = false }: {
  tag: string;
  mode?: TagFilterMode;
  onToggle?: (mode: TagFilterMode, element: HTMLElement) => void;
  delegated?: boolean;
}) {
  const clickable = !!onToggle || delegated;
  const className = `tag${clickable ? " tag-filter" : ""}${mode ? ` tag-filter-${mode}` : ""}`;
  if (onToggle) {
    const label = mode === "include" ? `Stop filtering by tag ${tag}` : mode === "exclude" ? `Stop excluding tag ${tag}` : `Filter by tag ${tag}`;
    return <button type="button" className={className} aria-label={label} title={tagFilterHint(tag, mode)}
      onClick={(event) => onToggle(tagClickMode(event), event.currentTarget)}
      onKeyDown={(event) => {
        // Browsers do not activate buttons for Cmd/Ctrl+Enter, so keyboard exclusion needs its own key.
        if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
        event.preventDefault();
        if (!event.repeat) onToggle("exclude", event.currentTarget);
      }}>{tag}</button>;
  }
  return <span className={className} data-filter-tag={delegated ? tag : undefined} title={clickable ? tagFilterHint(tag, mode) : tag}>{tag}</span>;
}
