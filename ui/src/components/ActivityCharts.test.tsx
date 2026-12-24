// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DashboardRunActivityDay } from "@paperclipai/shared";
import { ChartCard, IssueStatusChart, RunActivityChart, SuccessRateChart } from "./ActivityCharts";
import { ChartRangeGroup } from "./DayChart";

vi.mock("@/lib/router", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

let container: HTMLDivElement;
let root: Root;

const day = (date: string, succeeded: number, failed = 0): DashboardRunActivityDay => ({
  date,
  succeeded,
  failed,
  recovered: 0,
  other: 0,
  total: succeeded + failed,
  failedByErrorCode: failed ? { process_lost: failed } : {},
});
const activity = [
  day("2026-12-19", 8, 2), day("2026-12-20", 5), day("2026-12-21", 0), day("2026-12-22", 10),
  day("2026-12-23", 10), day("2026-12-24", 12, 3), day("2026-12-25", 1),
];

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-25T12:00:00Z") });
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const render = (node: ReactNode) => act(() => root.render(node));
const find = (selector: string) => container.querySelector<HTMLElement>(selector)!;
const button = (text: string) => Array.from(container.querySelectorAll("button")).find((item) => item.textContent === text)!;
const press = (element: HTMLElement, key: string) => act(() => void element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));
const runs = <ChartCard title="Run Activity" subtitle="Last 14 days"><RunActivityChart activity={activity} /></ChartCard>;

it("shows a crosshair and the change from the previous day for the focused day", () => {
  render(runs);
  expect(find("[data-crosshair]")).toBeNull();
  act(() => find('[data-day="2026-12-24"]').focus());
  expect(find("[data-crosshair-value]").textContent).toBe("15");
  expect(find("[data-crosshair-day]").textContent).toBe("12/24");
  expect(find('[role="tooltip"]').textContent).toContain("50%");
  expect(find('[role="tooltip"]').textContent).toContain("vs previous day");
  press(find('[data-day="2026-12-24"]'), "ArrowRight");
  expect(find('[role="tooltip"]').textContent).toContain("Today so far");
  expect(find('[role="tooltip"]').textContent).not.toContain("vs previous day");
});

it("removes a series from the totals when its legend is switched off, and never hides the last one", () => {
  render(runs);
  expect(find("[data-chart-headline]").textContent).toBe("51 runs");
  act(() => button("Failed").click());
  expect(button("Failed").getAttribute("aria-pressed")).toBe("false");
  expect(find("[data-chart-headline]").textContent).toBe("46 runs");
  act(() => button("Other").click());
  act(() => button("Succeeded").click());
  expect(find("[data-chart-headline]").textContent).toBe("51 runs");
});

it("leaves switched-off outcomes out of the day detail", () => {
  render(runs);
  act(() => button("Failed").click());
  act(() => find('[data-day="2026-12-19"]').click());
  expect(find("[data-chart-detail]").textContent).toContain("8 runs");
  expect(find("[data-chart-detail]").textContent).not.toContain("process_lost");
});

it("opens a day to its failure reasons and returns focus to that day", () => {
  render(runs);
  act(() => find('[data-day="2026-12-19"]').click());
  expect(find("[data-chart-detail]").textContent).toContain("process_lost");
  act(() => button("Back to chart").click());
  expect(document.activeElement).toBe(find('[data-day="2026-12-19"]'));
});

it("zooms every chart in the group and offers the way back", () => {
  render(
    <ChartRangeGroup>
      {runs}
      <ChartCard title="Success Rate"><SuccessRateChart activity={activity} /></ChartCard>
    </ChartRangeGroup>,
  );
  expect(container.querySelectorAll("[data-day]")).toHaveLength(14);
  press(find('[data-brush-end="start"]'), "ArrowRight");
  expect(container.querySelectorAll("[data-day]")).toHaveLength(12);
  act(() => button("Show all days").click());
  expect(container.querySelectorAll("[data-day]")).toHaveLength(14);
});

it("leaves a gap in the success rate on a day without runs", () => {
  render(<ChartCard title="Success Rate"><SuccessRateChart activity={activity} /></ChartCard>);
  expect(container.querySelectorAll("[data-rate-point]")).toHaveLength(6);
  expect(find("path").getAttribute("d")!.match(/M/g)).toHaveLength(2);
});

it("opens a day to links to the tasks created on it", () => {
  const issues = [
    { id: "a", identifier: "LYI-1", title: "First", status: "done", createdAt: new Date("2026-12-24T01:00:00Z") },
    { id: "b", identifier: "LYI-2", title: "Second", status: "todo", createdAt: new Date("2026-12-24T02:00:00Z") },
  ];
  render(<ChartCard title="Tasks by Status"><IssueStatusChart issues={issues} /></ChartCard>);
  act(() => button("Done").click());
  act(() => find('[data-day="2026-12-24"]').click());
  expect(Array.from(container.querySelectorAll("a"), (link) => link.getAttribute("href"))).toEqual(["/issues/LYI-2"]);
});
