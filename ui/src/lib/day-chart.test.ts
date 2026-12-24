import { describe, expect, it } from "vitest";
import { comparisonPeriods, daysInRange, describeChange, formatDaySpan, niceMax, rangeBetween } from "./day-chart";

const days = Array.from({ length: 14 }, (_, i) => `2026-12-${String(i + 12).padStart(2, "0")}`);
const today = "2026-12-25";

describe("comparisonPeriods", () => {
  it("splits the full period into equal halves and leaves out today", () => {
    const periods = comparisonPeriods(days, days, today)!;
    expect(formatDaySpan(periods.current)).toBe("12/19–12/24");
    expect(formatDaySpan(periods.previous)).toBe("12/13–12/18");
  });

  it("compares a zoomed range with the days just before it", () => {
    const periods = comparisonPeriods(days, days.slice(5, 8), today)!;
    expect(formatDaySpan(periods.current)).toBe("12/17–12/19");
    expect(formatDaySpan(periods.previous)).toBe("12/14–12/16");
  });

  it("has nothing to compare without two finished periods", () => {
    expect(comparisonPeriods(days, [today], today)).toBeNull();
    expect(comparisonPeriods(["2026-12-24", today], ["2026-12-24", today], today)).toBeNull();
  });
});

describe("describeChange", () => {
  it("is relative for counts and in points for rates", () => {
    expect(describeChange(112, 100, "count")).toEqual({ direction: "up", amount: "12%" });
    expect(describeChange(50, 100, "count")).toEqual({ direction: "down", amount: "50%" });
    expect(describeChange(0.8, 0.9, "rate")).toEqual({ direction: "down", amount: "10 pp" });
    expect(describeChange(4, 4, "count")).toEqual({ direction: "flat", amount: "0%" });
  });

  it("shows the count when the earlier value was zero, and nothing without a value", () => {
    expect(describeChange(5, 0, "count")).toEqual({ direction: "up", amount: "5" });
    expect(describeChange(0, 0, "count")).toEqual({ direction: "flat", amount: "0%" });
    expect(describeChange(null, 0.5, "rate")).toBeNull();
  });
});

it("keeps a range only when it is a real zoom that overlaps the data", () => {
  expect(rangeBetween(days, 6, 3)).toEqual({ start: days[3], end: days[6] });
  expect(rangeBetween(days, 4, 4)).toBeNull();
  expect(rangeBetween(days, 0, 13)).toBeNull();
  expect(daysInRange(days, { start: days[3]!, end: days[6]! })).toEqual(days.slice(3, 7));
  expect(daysInRange(days, { start: "2026-01-01", end: "2026-01-05" })).toEqual(days);
});

it("rounds the axis up to an even tick", () => {
  expect([0, 1, 3, 5, 9, 13, 45, 130].map(niceMax)).toEqual([2, 2, 4, 6, 10, 20, 60, 200]);
});
