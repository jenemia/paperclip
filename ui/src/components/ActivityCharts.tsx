import { uiStyle } from "@/lib/ui-refresh";
import { useMemo, type ReactNode } from "react";
import type { DashboardRunActivityDay, HeartbeatRun } from "@paperclipai/shared";
import { Link } from "@/lib/router";
import { dayKeyOf, getLast14Days } from "@/lib/day-chart";
import { ChartRangeLabel, DayChart, EnsureChartRange, type DaySeries, type DayValues } from "./DayChart";

function emptyRunDay(date: string): DashboardRunActivityDay {
  return { date, succeeded: 0, failed: 0, recovered: 0, other: 0, total: 0, failedByErrorCode: {} };
}

const runSeries: DaySeries[] = [
  { key: "succeeded", label: "Succeeded", color: "var(--status-task-icon-done)" },
  { key: "recovered", label: "Recovered", color: "var(--status-task-todo)" },
  { key: "failed", label: "Failed", color: "var(--status-task-icon-blocked)" },
  { key: "other", label: "Other", color: "var(--hex-737373)" },
];

export function ChartCard({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <EnsureChartRange>
      <div className="min-w-0 border border-border rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
          <ChartRangeLabel>
            {subtitle && <span className={uiStyle("text-(length:--text-nano) text-muted-foreground/60", "text-(length:--text-nano) text-muted-foreground")}>{subtitle}</span>}
          </ChartRangeLabel>
        </div>
        {children}
      </div>
    </EnsureChartRange>
  );
}

/* ---- Runs ---- */

type RunChartProps =
  | { activity?: DashboardRunActivityDay[] | null; runs?: never }
  | { runs?: HeartbeatRun[] | null; activity?: never };

function aggregateRuns(runs: readonly HeartbeatRun[] = []): DashboardRunActivityDay[] {
  const days = getLast14Days();
  const grouped = new Map<string, DashboardRunActivityDay>();
  for (const day of days) grouped.set(day, emptyRunDay(day));
  for (const run of runs) {
    const day = new Date(run.createdAt).toISOString().slice(0, 10);
    const entry = grouped.get(day);
    if (!entry) continue;
    if (run.status === "succeeded") {
      entry.succeeded++;
    } else if (run.status === "failed" || run.status === "timed_out") {
      // A flat run list has no retry-chain linkage, so recovery can't be derived
      // here (the company dashboard computes it server-side). Attribute the
      // failure to its error class so the breakdown still renders.
      entry.failed++;
      const code = run.errorCode && run.errorCode.length > 0 ? run.errorCode : "unknown";
      entry.failedByErrorCode[code] = (entry.failedByErrorCode[code] ?? 0) + 1;
    } else {
      entry.other++;
    }
    entry.total++;
  }
  return Array.from(grouped.values());
}

function resolveRunActivity(props: RunChartProps): DashboardRunActivityDay[] {
  if (Array.isArray(props.activity)) return props.activity;
  if (Array.isArray(props.runs)) return aggregateRuns(props.runs);
  return [];
}

function useRunDays({ activity, runs }: RunChartProps) {
  return useMemo(() => {
    const entries = resolveRunActivity({ activity, runs } as RunChartProps);
    const byDay = new Map(entries.map((entry) => [entry.date, entry]));
    const values = new Map<string, DayValues>(
      entries.map(({ date, succeeded, recovered, failed, other }) => [date, { succeeded, recovered, failed, other }]),
    );
    return { entries, byDay, values, days: entries.length > 0 ? entries.map((entry) => entry.date) : getLast14Days() };
  }, [activity, runs]);
}

/** What a day's runs came to, and why the failed ones failed, without the outcomes in `hidden`. */
function RunDayDetail({ entry, hidden }: { entry: DashboardRunActivityDay; hidden: ReadonlySet<string> }) {
  const outcomes = runSeries
    .map((item) => ({ ...item, count: entry[item.key as "succeeded" | "recovered" | "failed" | "other"] }))
    .filter((item) => item.count > 0 && !hidden.has(item.key));
  const total = outcomes.reduce((sum, item) => sum + item.count, 0);
  if (total === 0) return <p className="text-xs text-muted-foreground">No runs on this day</p>;
  const reasons = hidden.has("failed") ? [] : Object.entries(entry.failedByErrorCode ?? {}).sort((a, b) => b[1] - a[1]);
  return (
    <div className="space-y-3 text-xs">
      <ul className="space-y-1.5">
        {outcomes.map((item) => (
          <li key={item.key} className="flex items-center gap-1.5">
            <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
            <span className="text-muted-foreground">{item.label}</span>
            <span className="ml-auto tabular-nums">{item.count.toLocaleString("en-US")}</span>
            <span className="w-9 text-right tabular-nums text-muted-foreground">{`${Math.round((item.count / total) * 100)}%`}</span>
          </li>
        ))}
      </ul>
      {reasons.length > 0 ? (
        <div className="space-y-1.5">
          <h5 className="font-medium">Failure reasons</h5>
          <ul className="space-y-1">
            {reasons.map(([code, count]) => (
              <li key={code} className="flex items-baseline gap-3">
                <code className="min-w-0 break-words font-mono text-muted-foreground">{code}</code>
                <span className="ml-auto tabular-nums">{count.toLocaleString("en-US")}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export function RunActivityChart(props: RunChartProps) {
  const { entries, byDay, values, days } = useRunDays(props);
  if (!entries.some((entry) => entry.total > 0)) return <p className="text-xs text-muted-foreground">No runs yet</p>;

  const hasRecovered = entries.some((entry) => entry.recovered > 0);
  return (
    <DayChart
      kind="count"
      unit="runs"
      days={days}
      valuesByDay={values}
      series={runSeries.filter((item) => item.key !== "recovered" || hasRecovered)}
      renderDetail={(day, hidden) => <RunDayDetail hidden={hidden} entry={byDay.get(day) ?? emptyRunDay(day)} />}
    />
  );
}

// Recovered runs ultimately succeeded, so they count toward the rate rather
// than dragging it down as failures.
function successRate(period: DayValues[]): number | null {
  let succeeded = 0;
  let total = 0;
  for (const day of period) {
    succeeded += (day.succeeded ?? 0) + (day.recovered ?? 0);
    total += (day.succeeded ?? 0) + (day.recovered ?? 0) + (day.failed ?? 0) + (day.other ?? 0);
  }
  return total > 0 ? succeeded / total : null;
}

function successRateColor(rate: number) {
  return rate >= 0.8 ? "var(--status-task-icon-done)" : rate >= 0.5 ? "var(--hex-eab308)" : "var(--status-task-icon-blocked)";
}

export function SuccessRateChart(props: RunChartProps) {
  const { entries, byDay, values, days } = useRunDays(props);
  if (!entries.some((entry) => entry.total > 0)) return <p className="text-xs text-muted-foreground">No runs yet</p>;

  return (
    <DayChart
      kind="rate"
      unit="runs"
      days={days}
      valuesByDay={values}
      series={runSeries}
      rate={successRate}
      rateColor={successRateColor}
      renderDetail={(day, hidden) => <RunDayDetail hidden={hidden} entry={byDay.get(day) ?? emptyRunDay(day)} />}
    />
  );
}

/* ---- Tasks ---- */

interface ChartTask {
  id: string;
  title: string;
  identifier?: string | null;
  createdAt: Date;
}

/** Tasks created per day, split by `seriesOf`. */
function TaskDayChart<T extends ChartTask>({ issues, series, seriesOf }: { issues: T[]; series: DaySeries[]; seriesOf: (issue: T) => string }) {
  const { days, values, tasksByDay } = useMemo(() => {
    const days = getLast14Days();
    const tasksByDay = new Map<string, T[]>(days.map((day) => [day, []]));
    const values = new Map<string, DayValues>(days.map((day) => [day, {}]));
    for (const issue of issues) {
      const day = dayKeyOf(issue.createdAt);
      const counts = day ? values.get(day) : undefined;
      if (!day || !counts) continue;
      const key = seriesOf(issue);
      counts[key] = (counts[key] ?? 0) + 1;
      tasksByDay.get(day)!.push(issue);
    }
    return { days, values, tasksByDay };
  }, [issues, seriesOf]);

  const present = series.filter((item) => days.some((day) => (values.get(day)![item.key] ?? 0) > 0));
  if (present.length === 0) return <p className="text-xs text-muted-foreground">No tasks</p>;

  return (
    <DayChart
      kind="count"
      unit="tasks"
      days={days}
      valuesByDay={values}
      series={present}
      renderDetail={(day, hidden) => {
        const tasks = (tasksByDay.get(day) ?? []).filter((task) => !hidden.has(seriesOf(task)));
        if (tasks.length === 0) return <p className="text-xs text-muted-foreground">No tasks on this day</p>;
        return (
          <ul className="space-y-0.5">
            {tasks.map((task) => {
              const item = series.find((candidate) => candidate.key === seriesOf(task));
              return (
                <li key={task.id}>
                  <Link
                    to={`/issues/${task.identifier ?? task.id}`}
                    title={task.title}
                    className="flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs text-inherit no-underline hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: item?.color }} />
                    <span className="sr-only">{item?.label}</span>
                    {task.identifier ? <span className="shrink-0 font-mono text-muted-foreground">{task.identifier}</span> : null}
                    <span className="truncate" data-no-translate="">{task.title}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        );
      }}
    />
  );
}

const prioritySeries: DaySeries[] = [
  { key: "critical", label: "Critical", color: "var(--status-task-icon-blocked)" },
  { key: "high", label: "High", color: "var(--hex-f97316)" },
  { key: "medium", label: "Medium", color: "var(--hex-eab308)" },
  { key: "low", label: "Low", color: "var(--hex-6b7280)" },
];

const priorityOf = (issue: { priority: string }) => issue.priority;

export function PriorityChart({ issues }: { issues: (ChartTask & { priority: string })[] }) {
  return <TaskDayChart issues={issues} series={prioritySeries} seriesOf={priorityOf} />;
}

// DECISION-SHEET.md B5: chart status colors re-pointed at the canonical
// --status-task-* system (DESIGN.md principle 5 — an operator learns one
// status vocabulary; badge, row, chart, and log agree). Previously an
// independent palette (todo blue, in_progress violet, etc.). `backlog`
// deliberately keeps --project-none (pre-B5, per user ruling); the
// non-red priority series and warning success-rate tints retain their own hues.
// Progress, done, and blocked use the icon hues so bars and legends match
// the task icons in each theme.
const statusColors: Record<string, string> = {
  todo: "var(--status-task-todo)",
  in_progress: "var(--status-task-icon-in_progress)",
  in_review: "var(--status-task-in_review)",
  done: "var(--status-task-icon-done)",
  blocked: "var(--status-task-icon-blocked)",
  cancelled: "var(--status-task-cancelled)",
  backlog: "var(--project-none)",
};

const statusLabels: Record<string, string> = {
  todo: "To Do",
  in_progress: "In Progress",
  in_review: "In Review",
  done: "Done",
  blocked: "Blocked",
  cancelled: "Cancelled",
  backlog: "Backlog",
};

const statusSeries: DaySeries[] = ["todo", "in_progress", "in_review", "done", "blocked", "cancelled", "backlog"].map((status) => ({
  key: status,
  label: statusLabels[status]!,
  color: statusColors[status]!,
}));

const statusOf = (issue: { status: string }) => issue.status;

export function IssueStatusChart({ issues }: { issues: (ChartTask & { status: string })[] }) {
  return <TaskDayChart issues={issues} series={statusSeries} seriesOf={statusOf} />;
}
