/**
 * Issue annotations: badges, links, buttons and metadata that tools and agents
 * attach to issues through the REST API, MCP and the CLI, and that people see in
 * the web app. Each belongs to one issue and is owned by a source, the tool's
 * namespace (such as `ci`, `sentry` or `deploy-bot`). Within an issue and source
 * each has a key; writing the same source and key again replaces it, so tools can
 * re-run idempotently.
 *
 * Browser-safe and dependency-free: the server, the web app and the CLI share
 * these types, limits and checks.
 */
export const ANNOTATION_KINDS = ["badge", "link", "button", "metadata"] as const;
export type AnnotationKind = (typeof ANNOTATION_KINDS)[number];
/** The tones of plugin links (`ExternalLink.tone`). */
export const ANNOTATION_TONES = ["neutral", "info", "success", "warning", "danger"] as const;
export type AnnotationTone = (typeof ANNOTATION_TONES)[number];

export interface IssueAnnotation {
  source: string;
  key: string;
  kind: AnnotationKind;
  /** What people read. Metadata without a label of its own shows its key. */
  label: string;
  /** Badges only, such as Passing in CI · Passing. */
  status: string | null;
  /** Badges and buttons; neutral otherwise. */
  tone: AnnotationTone;
  /** Optional for badges (the badge becomes a link), required for links and buttons, null for metadata. */
  url: string | null;
  description: string | null;
  /** Metadata only: any JSON value. null otherwise. */
  value: unknown;
  createdAt: string;
  createdById: string | null;
  updatedAt: string;
  updatedById: string | null;
}
/** A badge as issue lists and the batched link refresh carry it (`Issue.badges`):
 * what cards, rows and previews show, never metadata. */
export type IssueBadge = Pick<IssueAnnotation, "source" | "key" | "label" | "status" | "tone" | "url" | "description">;
/** `GET /api/issues/external-links?ids=…`: the plugin links of each readable issue
 * (`links`), the requested issues that do not exist or that the caller cannot read
 * (`missing`) and, from servers with annotations, each readable issue's badges. */
export type IssueLinksBatch = {
  links: Record<string, import("./plugins").ExternalLink[]>;
  missing: string[];
  badges?: Record<string, IssueBadge[]>;
};

export const ANNOTATION_SOURCE_MAX_LENGTH = 40;
export const ANNOTATION_KEY_MAX_LENGTH = 100;
export const ANNOTATION_LABEL_MAX_LENGTH = 80;
export const ANNOTATION_STATUS_MAX_LENGTH = 40;
export const ANNOTATION_DESCRIPTION_MAX_LENGTH = 500;
export const ANNOTATION_URL_MAX_LENGTH = 2048;
/** The most a metadata value's JSON takes, in UTF-8 bytes. */
export const ANNOTATION_VALUE_MAX_BYTES = 4096;
/** Annotations one issue can hold, of every source together. */
export const ANNOTATIONS_PER_ISSUE_LIMIT = 100;
/** The largest request body an annotation write accepts. */
export const ANNOTATION_BODY_MAX_BYTES = 16 * 1024;

/** The fields each kind takes besides `kind`; every other field is refused. */
export const ANNOTATION_KIND_FIELDS: Record<AnnotationKind, { required: readonly string[]; optional: readonly string[] }> = {
  badge: { required: ["label"], optional: ["status", "tone", "url", "description"] },
  link: { required: ["label", "url"], optional: ["description"] },
  button: { required: ["label", "url"], optional: ["tone", "description"] },
  metadata: { required: ["value"], optional: ["label", "description"] },
};

const NAME = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/;
// Bidirectional embedding, override and isolate controls can make a label read
// differently from what it is (Trojan Source); line breaks belong to descriptions only.
const BIDI_CONTROL = /[\u202A-\u202E\u2066-\u2069]/;
const CONTROL = /\p{Cc}/u;
const LONE_SURROGATE = /\p{Cs}/u;
const characters = (text: string) => [...text].length;

/** Why a source or key is not a valid name, or null. Names are lowercase letters
 * and digits with single dots, dashes or underscores between them. */
export function annotationNameProblem(field: "source" | "key", value: unknown): string | null {
  const max = field === "source" ? ANNOTATION_SOURCE_MAX_LENGTH : ANNOTATION_KEY_MAX_LENGTH;
  if (typeof value === "string" && value.length <= max && NAME.test(value)) return null;
  return `The ${field} must be 1 to ${max} lowercase letters and digits, with single dots, dashes or underscores between them, such as ${field === "source" ? "ci or deploy-bot" : "build or e2e.chrome"}`;
}

/** Why a label, status or description cannot be shown, or null. Single-line texts
 * (label, status) take no control characters at all; descriptions take line breaks. */
export function annotationTextProblem(field: "label" | "status" | "description", value: string): string | null {
  const max = field === "label" ? ANNOTATION_LABEL_MAX_LENGTH : field === "status" ? ANNOTATION_STATUS_MAX_LENGTH : ANNOTATION_DESCRIPTION_MAX_LENGTH;
  if (field === "label" && !value) return "The label cannot be empty";
  if (characters(value) > max) return `The ${field} must be at most ${max} characters`;
  if (CONTROL.test(field === "description" ? value.replace(/\n/g, "") : value))
    return field === "description" ? "The description cannot contain control characters other than line breaks" : `The ${field} must be one line without control characters`;
  if (BIDI_CONTROL.test(value)) return `The ${field} cannot contain bidirectional override or isolate characters`;
  if (LONE_SURROGATE.test(value)) return `The ${field} is not valid Unicode text`;
  return null;
}

/** The canonical form of an absolute http(s) URL without credentials, or the problem. */
export function annotationUrl(value: string): { url: string } | { error: string } {
  if (value.length > ANNOTATION_URL_MAX_LENGTH) return { error: `The url must be at most ${ANNOTATION_URL_MAX_LENGTH} characters` };
  if (/[\s\p{Cc}]/u.test(value)) return { error: "The url cannot contain spaces or control characters; percent-encode them" };
  let url: URL;
  try { url = new URL(value); } catch { return { error: "The url must be an absolute http or https URL" }; }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { error: "The url must be an absolute http or https URL" };
  if (url.username || url.password) return { error: "The url cannot contain credentials" };
  if (url.href.length > ANNOTATION_URL_MAX_LENGTH) return { error: `The url must be at most ${ANNOTATION_URL_MAX_LENGTH} characters` };
  return { url: url.href };
}

/** Whether a value is what JSON can hold: JSON.parse turns 1e400 into Infinity, which JSON.stringify writes as null. */
function finiteJson(value: unknown): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(finiteJson);
  if (typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return (prototype === Object.prototype || prototype === null) && Object.values(value as Record<string, unknown>).every(finiteJson);
}
/** The JSON text of a metadata value, or the problem. */
export function annotationValueJson(value: unknown): { json: string } | { error: string } {
  if (value === undefined) return { error: "Metadata needs a value: any JSON value, such as a string, number, boolean, null, object or array" };
  let json: string;
  try { json = JSON.stringify(value); } catch { return { error: "The value must be JSON" }; }
  const bytes = new TextEncoder().encode(json).length;
  if (bytes > ANNOTATION_VALUE_MAX_BYTES) return { error: `The value must be at most ${ANNOTATION_VALUE_MAX_BYTES} bytes as JSON; this one is ${bytes}` };
  if (!finiteJson(value)) return { error: "The value must be JSON: strings, finite numbers, booleans, null, arrays and objects" };
  return { json };
}

/** What a write stores besides its source, key, times and people. */
export type AnnotationFields = Pick<IssueAnnotation, "kind" | "label" | "status" | "tone" | "url" | "description" | "value">;
const or = (list: readonly string[]) => list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list[0] ?? "";
const article = (kind: string) => kind === "metadata" ? "Metadata" : `A ${kind}`;

/**
 * Checks the body of an annotation write, `{kind, …}` with the fields of its
 * kind (ANNOTATION_KIND_FIELDS), and returns what is stored or the problem. Texts
 * are trimmed, line breaks in descriptions normalized to \n, an empty status,
 * url or description is none, a missing tone is neutral and metadata without a
 * label of its own is labelled with `key`. Optional fields may be null.
 */
export function parseAnnotationInput(input: unknown, key: string): { fields: AnnotationFields } | { error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { error: `Send a JSON object with kind (${or(ANNOTATION_KINDS)}) and the kind's fields` };
  const body = input as Record<string, unknown>;
  const kind = body.kind;
  if (typeof kind !== "string" || !(ANNOTATION_KINDS as readonly string[]).includes(kind))
    return { error: `The kind must be ${ANNOTATION_KINDS.slice(0, -1).join(", ")} or ${ANNOTATION_KINDS.at(-1)}` };
  const { required, optional } = ANNOTATION_KIND_FIELDS[kind as AnnotationKind];
  const takes = `${article(kind)} takes ${or([...required, ...optional])}`;
  for (const name of Object.keys(body)) {
    if (name !== "kind" && !required.includes(name) && !optional.includes(name)) return { error: `${takes}, not ${name}` };
  }
  for (const name of required) {
    if (!Object.hasOwn(body, name) || name !== "value" && body[name] === null) return { error: `${article(kind)} needs ${name}. ${takes}` };
  }
  const text = (name: "label" | "status" | "description"): { value: string | null } | { error: string } => {
    const raw = body[name];
    if (raw === undefined || raw === null) return { value: null };
    if (typeof raw !== "string") return { error: `The ${name} must be a string` };
    const value = (name === "description" ? raw.replace(/\r\n?/g, "\n") : raw).trim();
    // Only badges, links and buttons need a label; metadata without one shows its key.
    if (!value && (name !== "label" || kind === "metadata")) return { value: null };
    const problem = annotationTextProblem(name, value);
    return problem ? { error: problem } : { value };
  };
  const label = text("label"), status = text("status"), description = text("description");
  for (const result of [label, status, description]) if ("error" in result) return result;
  let tone: AnnotationTone = "neutral";
  if (body.tone !== undefined && body.tone !== null) {
    if (typeof body.tone !== "string" || !(ANNOTATION_TONES as readonly string[]).includes(body.tone))
      return { error: `The tone must be ${ANNOTATION_TONES.slice(0, -1).join(", ")} or ${ANNOTATION_TONES.at(-1)}` };
    tone = body.tone as AnnotationTone;
  }
  let url: string | null = null;
  if (body.url !== undefined && body.url !== null) {
    if (typeof body.url !== "string") return { error: "The url must be a string" };
    if (body.url.trim() || required.includes("url")) {
      const parsed = annotationUrl(body.url.trim());
      if ("error" in parsed) return parsed;
      url = parsed.url;
    }
  }
  let value: unknown = null;
  if (kind === "metadata") {
    const parsed = annotationValueJson(body.value);
    if ("error" in parsed) return parsed;
    value = JSON.parse(parsed.json);
  }
  const labelValue = (label as { value: string | null }).value;
  return { fields: {
    kind: kind as AnnotationKind,
    label: labelValue ?? key,
    status: (status as { value: string | null }).value,
    tone,
    url,
    description: (description as { value: string | null }).value,
    value,
  } };
}

/** A metadata value as one line of text: strings as they are, everything else as compact JSON. */
export function annotationValueText(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value) ?? "null";
}
