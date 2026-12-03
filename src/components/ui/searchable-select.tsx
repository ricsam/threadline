import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, Search } from "lucide-react";
import "./searchable-select.css";

export type SelectOption = { value: string; label: string; disabled?: boolean };

/** Search/list content for a popover. The owner controls dismissal and committing a choice. */
export function SearchableSelect({ label, value, options, disabled = false, onChange }: {
  label: string;
  value: string;
  options: SelectOption[];
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState<string>();
  const search = query.trim().toLocaleLowerCase();
  const matches = options.filter(option => option.label.toLocaleLowerCase().includes(search));
  const enabled = matches.filter(option => !option.disabled);
  const active = enabled.find(option => option.value === highlighted)
    ?? (!search ? enabled.find(option => option.value === value) : undefined)
    ?? enabled[0];
  const activeIndex = matches.findIndex(option => option === active);

  useEffect(() => {
    list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active?.value, activeIndex, query]);

  function choose(option: SelectOption) {
    if (!disabled && !option.disabled) onChange(option.value);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Never submit the surrounding issue form, including while confirming IME text.
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      if (!event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && active) choose(active);
      return;
    }
    if (event.nativeEvent.isComposing || disabled) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      if (!enabled.length) return;
      const index = enabled.findIndex(option => option === active);
      const next = (index + (event.key === "ArrowDown" ? 1 : -1) + enabled.length) % enabled.length;
      setHighlighted(enabled[next]!.value);
    }
  }

  return <div className="searchable-select">
    <label htmlFor={`${id}-search`}>{label}</label>
    <div className="searchable-select-search">
      <Search size={15} aria-hidden="true" />
      <input id={`${id}-search`} role="combobox" aria-expanded="true" aria-autocomplete="list"
        aria-controls={`${id}-list`} aria-activedescendant={active && !disabled ? `${id}-option-${activeIndex}` : undefined}
        aria-describedby={`${id}-help`} placeholder={`Search ${label.toLowerCase()}…`} autoComplete="off"
        value={query} disabled={disabled} onKeyDown={onKeyDown}
        onChange={event => { setQuery(event.target.value); setHighlighted(undefined); }} />
    </div>
    <div ref={list} id={`${id}-list`} role="listbox" aria-label={label} aria-disabled={disabled || undefined} className="searchable-select-list">
      {matches.map((option, index) => <div key={option.value} id={`${id}-option-${index}`} role="option"
        aria-selected={option.value === value} aria-disabled={disabled || option.disabled || undefined}
        data-active={!disabled && option === active} className="searchable-select-option"
        onMouseDown={event => event.preventDefault()} onClick={() => choose(option)}>
        <span>{option.label}</span>{option.value === value && <Check size={15} aria-hidden="true" />}
      </div>)}
    </div>
    <span className="sr-only" role="status">{matches.length ? `${matches.length} ${matches.length === 1 ? "option" : "options"} available.` : "No matches found."}</span>
    {!matches.length && <p className="searchable-select-empty" aria-hidden="true">No matches found.</p>}
    <p id={`${id}-help`} className="searchable-select-help">Type to filter. ↑ ↓ to navigate. Enter to select.</p>
  </div>;
}
