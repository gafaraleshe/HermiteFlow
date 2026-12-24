export function money(value: number | string, currency = "GBP"): string {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(
    Number(value)
  );
}

/** "31 Dec 2026". Plain dates have no time zone, so they are read as UTC. */
export function shortDate(value: Date | string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(typeof value === "string" && value.length === 10
      ? { timeZone: "UTC" }
      : {}),
  }).format(new Date(value));
}

/** Today, or `offset` days from it, as YYYY-MM-DD on the person's calendar. */
export function localDay(offset = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map(n => String(n).padStart(2, "0"))
    .join("-");
}

/** Whole days from today until a plain date. Negative once it has passed. */
export const daysUntil = (day: string) =>
  Math.round((Date.parse(day) - Date.parse(localDay())) / 86_400_000);

export function dueLabel(day: string): string {
  const n = daysUntil(day);
  if (n === 0) return "Due today";
  const days = `${Math.abs(n)} ${Math.abs(n) === 1 ? "day" : "days"}`;
  return n > 0 ? `Due in ${days}` : `${days} late`;
}
