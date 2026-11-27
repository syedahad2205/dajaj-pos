/**
 * Business days are India dates (YYYY-MM-DD), whatever the device or server
 * time zone is.
 */
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** YYYY-MM-DD of a moment in India time. */
export function istDateKey(d: Date = new Date()): string {
  return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** YYYY-MM-DD ± days, on the calendar date (no time-zone drift). */
export function shiftDateKey(key: string, days: number): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function isDateKey(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** First day of the month of a YYYY-MM-DD key. */
export function monthStartKey(key: string): string {
  return `${key.slice(0, 8)}01`;
}

/** Ready-made ranges for filters ("Today", "Last 7 days", "This month"…), in India dates. */
export function presetRange(preset: "today" | "yesterday" | "7d" | "month" | "30d", today: string = istDateKey()): { from: string; to: string } {
  switch (preset) {
    case "today": return { from: today, to: today };
    case "yesterday": { const y = shiftDateKey(today, -1); return { from: y, to: y }; }
    case "7d": return { from: shiftDateKey(today, -6), to: today };
    case "30d": return { from: shiftDateKey(today, -29), to: today };
    case "month": return { from: monthStartKey(today), to: today };
  }
}
