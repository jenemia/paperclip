/**
 * The arithmetic behind the dashboard's daily charts: which days are in view,
 * how the axis is scaled, and which two periods a change compares. Pure, so
 * the sparse and partial-day cases are tested without rendering.
 */

export interface DayRange {
  /** First day in view, as a UTC date key ("2026-12-19"). */
  start: string;
  /** Last day in view, inclusive. */
  end: string;
}

/** A zoom narrower than this shows one bar, which is what the day detail is for. */
export const MIN_RANGE_DAYS = 2;

export function getLast14Days(): string[] {
  return Array.from({ length: 14 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (13 - i));
    return d.toISOString().slice(0, 10);
  });
}

/** Day buckets are UTC, so "today" is the current UTC day. */
export function todayKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** The UTC day a timestamp falls on; null when it is missing or unreadable. */
export function dayKeyOf(timestamp: Date | string | null | undefined): string | null {
  const date = new Date(timestamp ?? NaN);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

/** "2026-12-09" as "12/9". */
export function formatDay(date: string): string {
  const [, month, day] = date.split("-");
  return `${Number(month)}/${Number(day)}`;
}

export function formatDaySpan(days: readonly string[]): string {
  const first = days[0];
  const last = days.at(-1);
  if (!first || !last) return "";
  return first === last ? formatDay(first) : `${formatDay(first)}–${formatDay(last)}`;
}

/** The days inside `range`; every day when the range no longer overlaps the data. */
export function daysInRange(days: readonly string[], range: DayRange | null): string[] {
  if (!range) return [...days];
  const inside = days.filter((day) => day >= range.start && day <= range.end);
  return inside.length >= MIN_RANGE_DAYS ? inside : [...days];
}

/** The range between two day positions in either order; null for all days or too few. */
export function rangeBetween(days: readonly string[], a: number, b: number): DayRange | null {
  const clamp = (index: number) => Math.min(days.length - 1, Math.max(0, index));
  const from = clamp(Math.min(a, b));
  const to = clamp(Math.max(a, b));
  if (to - from + 1 < MIN_RANGE_DAYS || to - from + 1 >= days.length) return null;
  return { start: days[from]!, end: days[to]! };
}

/** The next whole number at or above `value` that halves to a readable tick. */
export function niceMax(value: number): number {
  if (value <= 2) return 2;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 4, 6, 8, 10]) {
    const candidate = step * magnitude;
    if (candidate >= value && candidate % 2 === 0) return candidate;
  }
  return 10 * magnitude;
}

/**
 * Two equal, adjacent periods of finished days to compare. A zoomed range is
 * compared with the days just before it; when the data does not reach that far
 * back, the range is split in half. Today is left out because it is not over:
 * counting it would show a drop every morning.
 */
export function comparisonPeriods(
  days: readonly string[],
  visible: readonly string[],
  today: string,
): { current: string[]; previous: string[] } | null {
  const finished = visible.filter((day) => day < today);
  if (finished.length === 0) return null;
  const start = days.indexOf(finished[0]!);
  if (start >= finished.length) {
    return { current: finished, previous: days.slice(start - finished.length, start) };
  }
  const half = Math.floor(finished.length / 2);
  if (half === 0) return null;
  return { current: finished.slice(-half), previous: finished.slice(-half * 2, -half) };
}

export interface Change {
  direction: "up" | "down" | "flat";
  /** "12%", "3.4%", "5 pp", or a plain count when the earlier value was zero. */
  amount: string;
}

/** The change between two values: relative for counts, percentage points for rates (0 to 1). */
export function describeChange(current: number | null, previous: number | null, kind: "count" | "rate"): Change | null {
  if (current === null || previous === null) return null;
  const round = (value: number) => (value < 10 ? Math.round(value * 10) / 10 : Math.round(value));
  const difference = current - previous;
  let amount: string;
  if (kind === "rate") amount = `${round(Math.abs(difference) * 100)} pp`;
  // A percentage of zero has no meaning, so show the count itself.
  else if (previous === 0 && difference !== 0) amount = Math.abs(difference).toLocaleString("en-US");
  else amount = `${previous === 0 ? 0 : round((Math.abs(difference) / previous) * 100).toLocaleString("en-US")}%`;
  if (parseFloat(amount) === 0) return { direction: "flat", amount };
  return { direction: difference > 0 ? "up" : "down", amount };
}
