import { Fragment, useId, useRef, useState, type ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Plus, X } from "lucide-react";
import { Button } from "./ui/primitives";
import { Tooltip } from "./ui/tooltip";
import { issueFilterValues, type IssueFilter, type IssueFilterField, type IssueFilterGroup } from "../lib/issue-filters";
import { tagFilterMode } from "../lib/tag-filters";
import "./filter-builder.css";

export interface FilterFieldDefinition {
  key: IssueFilterField;
  label: string;
  kind?: "text" | "number" | "date";
  options?: { value: string; label: string }[];
  valueLabel?: string;
  fromLabel?: string;
  toLabel?: string;
}

/** Option fields (no kind) always choose from a checklist: "is" matches any checked value, "is not" none of them. */
type OptionMode = "is" | "isNot" | "matchesEvery";
const optionMode = (operator: IssueFilter["operator"]): OptionMode =>
  operator === "isOneOf" ? "is" : operator === "isNoneOf" ? "isNot" : operator;
/** One value keeps the scalar operators that every client understands; several use the multi-value operators. */
function optionSelection(mode: OptionMode, values: string[]): Pick<IssueFilter, "operator" | "value" | "values"> {
  if (mode === "matchesEvery") return { operator: mode, value: "", values };
  if (values.length > 1) return { operator: mode === "is" ? "isOneOf" : "isNoneOf", value: "", values };
  return { operator: mode, value: values[0] ?? "", values: undefined };
}
const optionHelp: Record<OptionMode, string> = {
  is: "Any selected value can match.",
  isNot: "No selected value can match.",
  matchesEvery: "All selected values must match.",
};
// Short lists, such as State, fit without scrolling and need no search box.
const SEARCHABLE_OPTIONS = 6;

function operators(field: FilterFieldDefinition): { value: IssueFilter["operator"]; label: string }[] {
  if (!field.kind) return [
    { value: "is", label: "is" },
    { value: "isNot", label: "is not" },
    ...(["labels", "tagged"].includes(field.key) ? [{ value: "matchesEvery" as const, label: "matches every" }] : []),
  ];
  const text = field.kind === "text" || field.kind === "number";
  return [
    { value: "is", label: text ? "contains" : "is in range" },
    { value: "isNot", label: text ? "does not contain" : "is outside range" },
  ];
}
const optionLabel = (field: FilterFieldDefinition, value: string) => field.options?.find((option) => option.value === value)?.label
  || `${value.replace(/^(label:|user:)/, "")} (unavailable)`;
function summary(filter: IssueFilter, field: FilterFieldDefinition) {
  if (!field.kind) {
    const values = issueFilterValues(filter), mode = optionMode(filter.operator);
    const operator = mode === "matchesEvery" ? "matches every" : values.length > 1 ? mode === "is" ? "is one of" : "is none of" : mode === "is" ? "is" : "is not";
    const display = (value: string) => `${field.key === "labels" && value.startsWith("label:") ? "#" : ""}${optionLabel(field, value)}`;
    return `${field.label} ${operator} ${values.map(display).join(", ") || "…"}`;
  }
  const values = field.kind === "date" ? `${filter.value || "Any date"} – ${filter.valueTo || "Any date"}` : filter.value.trim();
  return `${field.label} ${operators(field).find((operator) => operator.value === filter.operator)?.label || "is"} ${values || "…"}`;
}

/** A searchable checklist, so one filter can match several tags, people, projects, lanes or states. */
function OptionValues({ filter, field, update, disabled, search, setSearch }: {
  filter: IssueFilter; field: FilterFieldDefinition; update: (patch: Partial<IssueFilter>) => void; disabled: boolean;
  search: string; setSearch: (search: string) => void;
}) {
  const hintId = useId();
  const mode = optionMode(filter.operator);
  const selected = issueFilterValues(filter);
  // Keep selections that are no longer offered visible, so they can be removed.
  const options = [...field.options || [], ...selected.filter((value) => !field.options?.some((option) => option.value === value)).map((value) => ({ value, label: optionLabel(field, value) }))];
  const searchable = options.length > SEARCHABLE_OPTIONS;
  const query = searchable ? search.trim().toLocaleLowerCase() : "";
  const matching = options.filter((option) => option.label.toLocaleLowerCase().includes(query));
  // While searching, Enter toggles the first match, so several values can be picked by typing.
  const first = query ? matching[0] : undefined;
  const choose = (values: string[]) => update(optionSelection(mode, values));
  const toggle = (value: string) => choose(selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value]);
  return <div className="filter-values">
    {searchable ? <label>Values<input type="search" aria-label="Find filter values" aria-describedby={hintId} placeholder="Find a value…" value={search} disabled={disabled}
      onChange={(event) => setSearch(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        if (!first) return;
        toggle(first.value);
        setSearch("");
      }} /></label> : <span className="filter-values-caption">Values</span>}
    {searchable && <span id={hintId} className="sr-only">Press Enter to select or clear the first matching value.</span>}
    <div className="filter-value-options" role="group" aria-label={field.valueLabel || "Filter values"}>
      {matching.map((option) => <label key={option.value} className={option === first ? "filter-value-first" : undefined}>
        <input type="checkbox" disabled={disabled} checked={selected.includes(option.value)} onChange={() => toggle(option.value)} /><span>{option.label}</span>
        {option === first && <kbd aria-hidden="true">Enter</kbd>}
      </label>)}
      {!matching.length && <p className="muted">No matching values.</p>}
    </div>
    <div className="filter-editor-help">
      <p className="muted">{optionHelp[mode]} <span aria-live="polite">{selected.length} selected.</span></p>
      {selected.length > 0 && <button type="button" className="filter-values-clear" disabled={disabled} onClick={() => choose([])}>Clear selection</button>}
    </div>
  </div>;
}

function FilterEditor({ filter, field, fields, update, disabled }: {
  filter: IssueFilter; field: FilterFieldDefinition; fields: FilterFieldDefinition[];
  update: (patch: Partial<IssueFilter>) => void; disabled: boolean;
}) {
  const [search, setSearch] = useState("");
  const text = field.kind === "text" || field.kind === "number";
  return <div className="filter-editor-fields">
    <label>Field<select aria-label="Field" disabled={disabled} value={filter.field} onChange={(event) => {
      setSearch("");
      update({ field: event.target.value as IssueFilterField, operator: "is", value: "", valueTo: undefined, values: undefined });
    }}>{fields.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
    <label>Operator<select aria-label="Operator" disabled={disabled} value={field.kind ? filter.operator : optionMode(filter.operator)} onChange={(event) => {
      const operator = event.target.value as IssueFilter["operator"];
      update(field.kind ? { operator } : optionSelection(optionMode(operator), issueFilterValues(filter)));
    }}>{operators(field).map((operator) => <option key={operator.value} value={operator.value}>{operator.label}</option>)}</select></label>
    {field.kind === "date" ? <div className="filter-date-range">
      <label>From<input type="date" aria-label={field.fromLabel || "From"} disabled={disabled} value={filter.value} max={filter.valueTo || undefined} onChange={(event) => update({ value: event.target.value })} /></label>
      <label>To<input type="date" aria-label={field.toLabel || "To"} disabled={disabled} value={filter.valueTo || ""} min={filter.value || undefined} onChange={(event) => update({ valueTo: event.target.value })} /></label>
    </div> : text ? <label>Value<input aria-label={field.valueLabel || "Value"} disabled={disabled} inputMode={field.kind === "number" ? "numeric" : undefined} placeholder={field.kind === "number" ? "Issue number…" : "Text…"} value={filter.value} onChange={(event) => update({ value: event.target.value })} /></label>
      : <OptionValues filter={filter} field={field} update={update} disabled={disabled} search={search} setSearch={setSearch} />}
  </div>;
}

export function FilterBuilder({ value, onChange, fields, disabled = false, inlineActions, actions }: {
  value: IssueFilterGroup;
  onChange: (value: IssueFilterGroup) => void;
  fields: FilterFieldDefinition[];
  disabled?: boolean;
  /** Inline actions placed beside Clear (e.g., project board "Reset to default"). */
  inlineActions?: ReactNode;
  actions?: ReactNode;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const helpId = useId();
  const update = (id: string, patch: Partial<IssueFilter>) => onChange({ ...value, conditions: value.conditions.map((filter) => filter.id === id ? { ...filter, ...patch } : filter) });
  const remove = (id: string, index: number) => {
    setEditing(null);
    onChange({ ...value, conditions: value.conditions.filter((filter) => filter.id !== id) });
    requestAnimationFrame(() => {
      const chips = root.current?.querySelectorAll<HTMLButtonElement>(".filter-chip-edit");
      (chips?.[Math.min(index, chips.length - 1)] || addButton.current)?.focus();
    });
  };
  return <div ref={root} className="filter-builder">
    <div className="filter-chips">
      {value.conditions.map((filter, index) => {
        const field = fields.find((field) => field.key === filter.field);
        if (!field) return null;
        const label = summary(filter, field);
        // Tag chips share the include/exclude colors of the highlighted tags they filter by.
        const tone = tagFilterMode(filter);
        return <Fragment key={filter.id}>
          {index > 0 && <span className="filter-join" aria-hidden="true">{value.conjunction.toUpperCase()}</span>}
          <Popover.Root open={editing === filter.id && !disabled} onOpenChange={(open) => setEditing(open ? filter.id : null)}>
            <div className={`filter-chip${tone ? ` filter-chip-${tone}` : ""}`}>
              <Tooltip content={label}><Popover.Trigger asChild><button type="button" className="filter-chip-edit" data-filter-id={filter.id} disabled={disabled} aria-label={`Edit filter: ${label}`}>{label}</button></Popover.Trigger></Tooltip>
              <button type="button" className="filter-chip-remove" aria-label={`Remove filter: ${label}`} disabled={disabled} onClick={() => remove(filter.id, index)}><X size={12} strokeWidth={1.9} /></button>
            </div>
            <Popover.Portal><Popover.Content className="filter-editor" align="start" sideOffset={8} collisionPadding={12} aria-label="Edit filter">
              <strong>Edit filter</strong>
              <FilterEditor filter={filter} field={field} fields={fields} disabled={disabled} update={(patch) => update(filter.id, patch)} />
              <div className="filter-editor-actions"><Button type="button" variant="secondary" disabled={disabled} onClick={() => remove(filter.id, index)}>Remove filter</Button><Popover.Close asChild><Button type="button">Done</Button></Popover.Close></div>
            </Popover.Content></Popover.Portal>
          </Popover.Root>
        </Fragment>;
      })}
      <Button ref={addButton} type="button" variant="ghost" className="filter-add" disabled={disabled || !fields.length} aria-label="Add filter" onClick={() => {
        const id = crypto.randomUUID();
        onChange({ ...value, conditions: [...value.conditions, { id, field: fields.find((field) => field.key === "title")?.key || fields[0].key, operator: "is", value: "" }] });
        setEditing(id);
      }}><Plus size={12} strokeWidth={2} />Filter</Button>
    </div>
    {(value.conditions.length >= 2 || value.conditions.length > 0 || inlineActions) && <div className="filter-bar-controls">
      {value.conditions.length >= 2 && <div className="filter-conjunction"><span className={value.conjunction === "and" ? "filter-mode-active" : ""}>AND</span>
        <button type="button" role="switch" aria-label="Match any filter (OR)" aria-describedby={helpId} aria-checked={value.conjunction === "or"} className="filter-conjunction-switch" disabled={disabled} onClick={() => onChange({ ...value, conjunction: value.conjunction === "and" ? "or" : "and" })}><span /></button>
        <span className={value.conjunction === "or" ? "filter-mode-active" : ""}>OR</span>
      </div>}
      {value.conditions.length > 0 && <Button type="button" variant="ghost" className="filter-clear" disabled={disabled} aria-label="Clear filters" onClick={() => { setEditing(null); onChange({ conjunction: "and", conditions: [] }); addButton.current?.focus(); }}>Clear</Button>}
      {inlineActions}
    </div>}
    {actions && <div className="filter-extra-actions">{actions}</div>}
    <span id={helpId} className="sr-only">{value.conjunction === "and" ? "Every filter must match." : "At least one filter must match."} Empty filters are ignored. Search further narrows the results.</span>
  </div>;
}
