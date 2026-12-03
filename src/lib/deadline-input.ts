/** datetime-local uses the browser's local timezone; never parse it as UTC. */
export function deadlineInputValue(at: string): string {
  const date = new Date(at);
  if (!Number.isFinite(date.getTime())) return "";
  const pad = (value: number, length = 2) => String(value).padStart(length, "0");
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function parseDeadlineInput(value: string, original?: string | null): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value) || value.startsWith("0000")) {
    throw new Error("Choose a valid deadline date and time.");
  }
  const normalized = value.length === 16 ? `${value}:00` : value;
  // Preserve original precision (and an ambiguous DST offset) when unchanged.
  if (original && deadlineInputValue(original) === normalized) return original;
  const date = new Date(normalized);
  if (!Number.isFinite(date.getTime()) || deadlineInputValue(date.toISOString()) !== normalized) {
    throw new Error("This date and time does not exist in your timezone. Choose another time.");
  }
  return date.toISOString();
}
