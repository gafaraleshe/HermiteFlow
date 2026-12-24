/** One CSV cell. Text that a spreadsheet would run as a formula is defused. */
export function csvCell(value: unknown): string {
  let s = value == null ? "" : String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s) && isNaN(Number(s)))
    s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const toCsv = (rows: unknown[][]) =>
  rows.map(r => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
