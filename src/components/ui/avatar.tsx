/** A stable accent tone (0–5) for a person, so each keeps one colour everywhere (FNV-1a of the key). */
export function avatarTone(key: string | null | undefined): number {
  let hash = 0x811c9dc5;
  for (const char of key ?? "") hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0;
  return hash % 6;
}

/** Initials avatar. Decorative unless it has a title: the name stands beside it or in the title. */
export function Avatar({ name, id, size, className = "", title }: {
  name: string | null | undefined;
  /** The identity the tone derives from; defaults to the name. */
  id?: string | null;
  size?: "small" | "large";
  className?: string;
  title?: string;
}) {
  // An unknown person (no id, no name) stays neutral.
  const key = id ?? name;
  return <span className={`avatar${size ? ` ${size}` : ""}${className ? ` ${className}` : ""}`} data-tone={key ? avatarTone(key) : undefined}
    title={title} role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
    {name?.trim().slice(0, 1) || "?"}
  </span>;
}

/** Up to `max` overlapping avatars, then "+N". Renders nothing for an empty list. */
export function AvatarStack({ people, label, max = 3, className = "" }: {
  people: { id: string; name: string }[];
  /** What the people are to the thing beside them, such as "Tagged"; it starts the accessible name. */
  label: string;
  max?: number;
  className?: string;
}) {
  if (!people.length) return null;
  const names = people.map((person) => person.name || "Unknown user").join(", ");
  return <span className={`avatar-stack${className ? ` ${className}` : ""}`} role="img" aria-label={`${label}: ${names}`} title={`${label}: ${names}`}>
    {people.slice(0, max).map((person) => <Avatar key={person.id} name={person.name} id={person.name ? person.id : null} size="small" />)}
    {people.length > max && <span className="avatar small avatar-more" aria-hidden="true">+{people.length - max}</span>}
  </span>;
}
