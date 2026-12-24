import { ArrowLeft } from "lucide-react";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent, ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  comparisonPeriods,
  daysInRange,
  describeChange,
  formatDay,
  formatDaySpan,
  MIN_RANGE_DAYS,
  niceMax,
  rangeBetween,
  todayKey,
  type Change,
  type DayRange,
} from "@/lib/day-chart";

/**
 * One chart of daily values: bars stacked by series, or a line for a rate.
 * It owns the shared behaviour — crosshair, tooltip, legend toggle, brush zoom,
 * day detail and period change. Callers own the data and the detail content.
 */

/* ---- Shared range ---- */

interface ChartRangeState {
  range: DayRange | null;
  setRange: (range: DayRange | null) => void;
  hoverDay: string | null;
  setHoverDay: (day: string | null) => void;
}

const ChartRangeContext = createContext<ChartRangeState | null>(null);

/** Charts inside one group zoom together and share the crosshair day. */
export function ChartRangeGroup({ children }: { children: ReactNode }) {
  const [range, setRange] = useState<DayRange | null>(null);
  const [hoverDay, setHoverDay] = useState<string | null>(null);
  const value = useMemo(() => ({ range, setRange, hoverDay, setHoverDay }), [range, hoverDay]);
  return <ChartRangeContext.Provider value={value}>{children}</ChartRangeContext.Provider>;
}

/** Keeps the group's range when there is one; otherwise gives a lone chart its own. */
export function EnsureChartRange({ children }: { children: ReactNode }) {
  return useContext(ChartRangeContext) ? children : <ChartRangeGroup>{children}</ChartRangeGroup>;
}

/* ---- Parts ---- */

const ARROWS = { up: "▲", down: "▼", flat: "–" } as const;
const DIRECTION_WORDS = { up: "Increased by", down: "Decreased by", flat: "No change" } as const;

function ChangeIndicator({ change, className }: { change: Change; className?: string }) {
  return (
    <span className={cn("whitespace-nowrap font-medium tabular-nums text-foreground", className)} data-change={change.direction}>
      <span aria-hidden="true">{ARROWS[change.direction]} </span>
      <span className="sr-only">{`${DIRECTION_WORDS[change.direction]} `}</span>
      {change.amount}
    </span>
  );
}

export interface DaySeries {
  key: string;
  label: string;
  color: string;
}

export type DayValues = Record<string, number>;

const percent = (share: number) => `${share * 100}%`;

function Legend({ series, hidden, onToggle }: { series: readonly DaySeries[]; hidden: ReadonlySet<string>; onToggle: (key: string) => void }) {
  return (
    <div className="flex flex-wrap gap-x-1 gap-y-0.5 -mx-1.5" role="group" aria-label="Show or hide series">
      {series.map((item) => {
        const visible = !hidden.has(item.key);
        return (
          <button
            key={item.key}
            type="button"
            aria-pressed={visible}
            onClick={() => onToggle(item.key)}
            className={cn(
              "flex items-center gap-1 rounded-md px-1.5 py-1 text-(length:--text-nano) text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              !visible && "line-through opacity-60",
            )}
          >
            <span
              className="size-2 shrink-0 rounded-full border"
              style={{ borderColor: item.color, backgroundColor: visible ? item.color : "transparent" }}
            />
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

/** The whole period in miniature. Drag across it, or move its two ends, to zoom. */
function Brush({
  days,
  totals,
  visible,
  onChange,
}: {
  days: readonly string[];
  totals: readonly number[];
  visible: readonly string[];
  onChange: (range: DayRange | null) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ anchor: number; at: number } | null>(null);
  const first = Math.max(0, days.indexOf(visible[0]!));
  const last = Math.max(first, days.indexOf(visible.at(-1)!));
  const from = drag ? Math.min(drag.anchor, drag.at) : first;
  const to = drag ? Math.max(drag.anchor, drag.at) : last;
  const max = Math.max(...totals) || 1;

  const indexAt = (clientX: number) => {
    const box = trackRef.current?.getBoundingClientRect();
    if (!box || box.width === 0) return 0;
    return Math.min(days.length - 1, Math.max(0, Math.floor(((clientX - box.left) / box.width) * days.length)));
  };

  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const at = indexAt(event.clientX);
    // Grabbing an end keeps the other end in place.
    const end = (event.target as HTMLElement).closest<HTMLElement>("[data-brush-end]")?.dataset.brushEnd;
    setDrag({ anchor: end === "start" ? last : end === "end" ? first : at, at });
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const finish = () => {
    if (!drag) return;
    // A plain click, or a drag over every day, returns to the full period.
    onChange(rangeBetween(days, drag.anchor, drag.at));
    setDrag(null);
  };

  const step = (end: "start" | "end") => (event: KeyboardEvent) => {
    const by = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (by === 0) return;
    event.preventDefault();
    const nextFirst = end === "start" ? Math.min(last - MIN_RANGE_DAYS + 1, Math.max(0, first + by)) : first;
    const nextLast = end === "end" ? Math.max(first + MIN_RANGE_DAYS - 1, Math.min(days.length - 1, last + by)) : last;
    onChange(rangeBetween(days, nextFirst, nextLast));
  };

  const handle = (end: "start" | "end") => {
    const index = end === "start" ? first : last;
    return (
      <span
        role="slider"
        tabIndex={0}
        aria-label={end === "start" ? "First day shown" : "Last day shown"}
        aria-valuemin={0}
        aria-valuemax={days.length - 1}
        aria-valuenow={index}
        aria-valuetext={formatDay(days[index]!)}
        data-brush-end={end}
        onKeyDown={step(end)}
        className={cn(
          "absolute inset-y-0 flex w-3 cursor-ew-resize items-center justify-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          end === "start" ? "left-0 -translate-x-1/2" : "right-0 translate-x-1/2",
        )}
      >
        <span className="h-3 w-1 rounded-full bg-muted-foreground" />
      </span>
    );
  };

  return (
    <div
      ref={trackRef}
      title="Drag to zoom in on a range"
      data-chart-brush=""
      className="relative flex h-6 cursor-crosshair touch-pan-y select-none items-end rounded-sm bg-muted/50"
      onPointerDown={start}
      onPointerMove={(event) => drag && setDrag({ ...drag, at: indexAt(event.clientX) })}
      onPointerUp={finish}
      onPointerCancel={() => setDrag(null)}
    >
      {totals.map((total, index) => (
        <span key={days[index]} className="flex h-full flex-1 items-end px-px" aria-hidden="true">
          <span
            className={cn("w-full bg-muted-foreground", index >= from && index <= to ? "opacity-60" : "opacity-20")}
            style={{ height: percent((total / max) * 0.8) }}
          />
        </span>
      ))}
      <span
        className="absolute inset-y-0 rounded-sm border border-muted-foreground/50"
        style={{ left: percent(from / days.length), width: percent((to - from + 1) / days.length) }}
      >
        {handle("start")}
        {handle("end")}
      </span>
    </div>
  );
}

/* ---- Chart ---- */

export interface DayChartProps {
  days: readonly string[];
  valuesByDay: ReadonlyMap<string, DayValues>;
  /** "count" stacks the visible series as bars; "rate" draws `rate` (0 to 1) as a line. */
  kind: "count" | "rate";
  /** Stacked bottom to top. For a rate, the values its tooltip lists. */
  series: readonly DaySeries[];
  /** Plural noun of what is counted. */
  unit: "runs" | "tasks";
  /** The rate over one or more days; null when nothing happened in them. */
  rate?: (days: DayValues[]) => number | null;
  /** The point colour for a day's rate. */
  rateColor?: (rate: number) => string;
  /** What a day opens to. `hidden` holds the series switched off in the legend. */
  renderDetail: (day: string, hidden: ReadonlySet<string>) => ReactNode;
}

export function countLabel(count: number, unit: "runs" | "tasks") {
  return `${count.toLocaleString("en-US")} ${count === 1 ? unit.slice(0, -1) : unit}`;
}

const formatRate = (rate: number) => `${Math.round(rate * 100)}%`;

export function DayChart({ days, valuesByDay, kind, series, unit, rate, rateColor, renderDetail }: DayChartProps) {
  const group = useContext(ChartRangeContext);
  if (!group) throw new Error("DayChart must be rendered inside a ChartCard or ChartRangeGroup");
  const { range, setRange, hoverDay, setHoverDay } = group;
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [active, setActive] = useState(false);
  const [detailDay, setDetailDay] = useState<string | null>(null);
  const plotRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const returnToDay = useRef<string | null>(null);

  useEffect(() => {
    if (detailDay) {
      returnToDay.current = detailDay;
      backRef.current?.focus();
    } else if (returnToDay.current) {
      plotRef.current?.querySelector<HTMLElement>(`[data-day="${returnToDay.current}"]`)?.focus();
      returnToDay.current = null;
    }
  }, [detailDay]);

  const today = todayKey();
  const visibleDays = daysInRange(days, range);
  const shown = series.filter((item) => !hidden.has(item.key));
  const valuesOf = (day: string): DayValues => valuesByDay.get(day) ?? {};
  const countOf = (day: string) => shown.reduce((sum, item) => sum + (valuesOf(day)[item.key] ?? 0), 0);
  const measure = (period: readonly string[]): number | null =>
    kind === "rate" ? (rate?.(period.map(valuesOf)) ?? null) : period.reduce((sum, day) => sum + countOf(day), 0);
  const format = (value: number | null) => (value === null ? "–" : kind === "rate" ? formatRate(value) : value.toLocaleString("en-US"));

  if (detailDay) {
    return (
      <div className="space-y-2" data-chart-detail={detailDay}>
        <button
          ref={backRef}
          type="button"
          onClick={() => setDetailDay(null)}
          onKeyDown={(event) => event.key === "Escape" && setDetailDay(null)}
          className="-ml-1.5 flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span>Back to chart</span>
        </button>
        <div className="flex items-baseline justify-between gap-2">
          <h4 className="text-sm font-semibold tabular-nums">{formatDay(detailDay)}</h4>
          <span className="text-xs text-muted-foreground">{countLabel(countOf(detailDay), unit)}</span>
        </div>
        <div className="max-h-40 overflow-y-auto">{renderDetail(detailDay, hidden)}</div>
      </div>
    );
  }

  const max = kind === "rate" ? 1 : niceMax(Math.max(...visibleDays.map(countOf), 0));
  const periods = comparisonPeriods(days, visibleDays, today);
  const change = periods && describeChange(measure(periods.current), measure(periods.previous), kind);
  const headline = measure(visibleDays);
  const hoverIndex = hoverDay ? visibleDays.indexOf(hoverDay) : -1;
  const hoverValue = hoverIndex >= 0 ? measure([hoverDay!]) : null;
  const centre = (index: number) => (index + 0.5) / visibleDays.length;
  const labelled = new Set([0, Math.floor((visibleDays.length - 1) / 2), visibleDays.length - 1]);

  const toggle = (key: string) =>
    setHidden((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      // Hiding the last visible series would leave nothing to read, so show all again.
      return series.every((item) => next.has(item.key)) ? new Set() : next;
    });

  const moveFocus = (event: KeyboardEvent, index: number) => {
    const next =
      event.key === "ArrowLeft" ? index - 1 : event.key === "ArrowRight" ? index + 1 : event.key === "Home" ? 0 : event.key === "End" ? visibleDays.length - 1 : null;
    if (event.key === "Escape") {
      setActive(false);
      setHoverDay(null);
    }
    if (next === null || !visibleDays[next]) return;
    event.preventDefault();
    plotRef.current?.querySelector<HTMLElement>(`[data-day="${visibleDays[next]}"]`)?.focus();
  };

  const show = (day: string) => {
    setActive(true);
    setHoverDay(day);
  };
  const hide = () => {
    setActive(false);
    setHoverDay(null);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <span className="text-lg font-semibold tabular-nums" data-chart-headline="">
          {kind === "rate" ? format(headline) : countLabel(headline ?? 0, unit)}
        </span>
        {change && periods ? (
          <span className="flex flex-wrap items-baseline gap-x-1.5 text-(length:--text-nano) text-muted-foreground">
            <ChangeIndicator change={change} className="text-xs" />
            <span className="tabular-nums">{formatDaySpan(periods.current)}</span>
            <span className="tabular-nums">{`vs ${formatDaySpan(periods.previous)}`}</span>
          </span>
        ) : null}
      </div>

      <div className="flex">
        {/* Value axis */}
        <div className="relative h-24 w-8 shrink-0 text-(length:--text-nano) tabular-nums text-muted-foreground" aria-hidden="true">
          {[1, 0.5, 0].map((share) =>
            // The crosshair's value replaces a tick it would cover.
            hoverValue !== null && Math.abs(hoverValue / max - share) < 0.16 ? null : (
              <span key={share} className="absolute right-1.5 -translate-y-1/2 leading-none" style={{ top: percent(1 - share) }}>
                {format(max * share)}
              </span>
            ),
          )}
          {hoverValue !== null ? (
            <span
              className="absolute right-0.5 z-10 -translate-y-1/2 rounded-sm bg-foreground px-1 py-0.5 leading-none text-background"
              style={{ top: percent(1 - hoverValue / max) }}
              data-crosshair-value=""
            >
              {format(hoverValue)}
            </span>
          ) : null}
        </div>

        <div className="min-w-0 flex-1">
          <div ref={plotRef} className="relative h-24" role="group" aria-label="Daily values" onPointerLeave={hide}>
            {[1, 0.5, 0].map((share) => (
              <span key={share} className="absolute inset-x-0 border-t border-border" style={{ top: percent(1 - share) }} aria-hidden="true" />
            ))}
            {hoverIndex >= 0 ? (
              <span
                className="pointer-events-none absolute inset-y-0 border-l border-dashed border-muted-foreground"
                style={{ left: percent(centre(hoverIndex)) }}
                data-crosshair=""
                aria-hidden="true"
              />
            ) : null}

            {kind === "rate" ? (
              <RateLine
                points={visibleDays.map((day, index) => ({ day, x: centre(index), rate: measure([day]) }))}
                hoverDay={hoverDay}
                color={rateColor}
              />
            ) : null}

            <div className="absolute inset-0 flex items-end">
              {visibleDays.map((day, index) => {
                const total = countOf(day);
                const value = measure([day]);
                return (
                  <button
                    key={day}
                    type="button"
                    data-day={day}
                    // One tab stop for the plot; arrow keys move between days.
                    tabIndex={(hoverIndex >= 0 ? hoverIndex : visibleDays.length - 1) === index ? 0 : -1}
                    aria-label={`${formatDay(day)}: ${kind === "rate" ? format(value) : countLabel(total, unit)}`}
                    onPointerEnter={() => show(day)}
                    onFocus={() => show(day)}
                    onBlur={hide}
                    onKeyDown={(event) => moveFocus(event, index)}
                    onClick={() => {
                      hide();
                      setDetailDay(day);
                    }}
                    className={cn(
                      "flex h-full min-w-0 flex-1 cursor-pointer flex-col justify-end rounded-sm px-px transition-opacity motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      kind === "count" && hoverIndex >= 0 && hoverIndex !== index && "opacity-40",
                    )}
                  >
                    {kind === "count" && total > 0 ? (
                      <span
                        className="mx-auto flex min-h-0.5 w-full max-w-8 flex-col-reverse gap-px overflow-hidden rounded-t-sm"
                        style={{ height: percent(total / max) }}
                      >
                        {shown.map((item) =>
                          (valuesOf(day)[item.key] ?? 0) > 0 ? (
                            <span key={item.key} data-series={item.key} style={{ flex: valuesOf(day)[item.key], backgroundColor: item.color }} />
                          ) : null,
                        )}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            {hoverValue !== null ? (
              <span
                className="pointer-events-none absolute inset-x-0 border-t border-dashed border-muted-foreground"
                style={{ top: percent(1 - hoverValue / max) }}
                aria-hidden="true"
              />
            ) : null}

            {active && hoverIndex >= 0 ? (
              <div
                role="tooltip"
                className="pointer-events-none absolute top-0 z-50 w-max max-w-48 space-y-1 rounded-md border border-border bg-popover px-2.5 py-2 text-xs text-popover-foreground shadow-(--shadow-menu)"
                style={
                  // Sit beside the day, on the side with more room.
                  centre(hoverIndex) < 0.5
                    ? { left: `calc(${percent(centre(hoverIndex))} + 1rem)` }
                    : { right: `calc(${percent(1 - centre(hoverIndex))} + 1rem)` }
                }
              >
                <DayTooltip
                  day={hoverDay!}
                  isToday={hoverDay === today}
                  value={kind === "rate" ? format(hoverValue) : countLabel(hoverValue ?? 0, unit)}
                  change={
                    // A day still in progress is not comparable with a finished one.
                    hoverDay === today || !days[days.indexOf(hoverDay!) - 1]
                      ? null
                      : describeChange(hoverValue, measure([days[days.indexOf(hoverDay!) - 1]!]), kind)
                  }
                  rows={shown.map((item) => ({ ...item, count: valuesOf(hoverDay!)[item.key] ?? 0 })).filter((item) => item.count > 0)}
                />
              </div>
            ) : null}
          </div>

          {/* Day axis */}
          <div className="relative mt-1.5 h-4 text-(length:--text-nano) tabular-nums text-muted-foreground" aria-hidden="true">
            {visibleDays.map((day, index) =>
              labelled.has(index) && (hoverIndex < 0 || Math.abs(centre(index) - centre(hoverIndex)) > 0.12) ? (
                <span key={day} className="absolute -translate-x-1/2 leading-none" style={{ left: percent(centre(index)) }}>
                  {formatDay(day)}
                </span>
              ) : null,
            )}
            {hoverIndex >= 0 ? (
              <span
                className="absolute z-10 -translate-x-1/2 -translate-y-0.5 rounded-sm bg-foreground px-1 py-0.5 leading-none text-background"
                style={{ left: percent(centre(hoverIndex)) }}
                data-crosshair-day=""
              >
                {formatDay(hoverDay!)}
              </span>
            ) : null}
          </div>

          <Brush days={days} totals={days.map((day) => measure([day]) ?? 0)} visible={visibleDays} onChange={setRange} />
        </div>
      </div>

      {kind === "count" ? <Legend series={series} hidden={hidden} onToggle={toggle} /> : null}
    </div>
  );
}

function DayTooltip({ day, isToday, value, change, rows }: { day: string; isToday: boolean; value: string; change: Change | null; rows: (DaySeries & { count: number })[] }) {
  return (
    <>
      <p className="flex gap-1.5 text-(length:--text-nano) text-muted-foreground">
        <span className="tabular-nums">{formatDay(day)}</span>
        {isToday ? <span>Today so far</span> : null}
      </p>
      <p className="text-sm font-semibold tabular-nums">{value}</p>
      {change ? (
        <p className="flex gap-1 text-(length:--text-nano) text-muted-foreground">
          <ChangeIndicator change={change} />
          <span>vs previous day</span>
        </p>
      ) : null}
      {rows.map((row) => (
        <p key={row.key} className="flex items-center gap-1.5">
          <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: row.color }} />
          <span className="text-muted-foreground">{row.label}</span>
          <span className="ml-auto pl-3 tabular-nums">{row.count.toLocaleString("en-US")}</span>
        </p>
      ))}
    </>
  );
}

/** A line that breaks on days without a value, with a point on each day that has one. */
function RateLine({ points, hoverDay, color }: { points: { day: string; x: number; rate: number | null }[]; hoverDay: string | null; color?: (rate: number) => string }) {
  let path = "";
  points.forEach((point, index) => {
    if (point.rate === null) return;
    path += `${index > 0 && points[index - 1]!.rate !== null ? "L" : "M"}${point.x * 100} ${(1 - point.rate) * 100} `;
  });
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden="true">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" focusable="false">
        <path d={path} fill="none" className="stroke-foreground" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      {points.map((point) =>
        point.rate === null ? null : (
          <span
            key={point.day}
            className={cn("absolute -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-background", point.day === hoverDay ? "size-3" : "size-2")}
            style={{ left: percent(point.x), top: percent(1 - point.rate), backgroundColor: color?.(point.rate) ?? "var(--foreground)" }}
            data-rate-point={point.day}
          />
        ),
      )}
    </div>
  );
}

/** Replaces the card's subtitle while zoomed, with the way back. */
export function ChartRangeLabel({ children }: { children: ReactNode }) {
  const group = useContext(ChartRangeContext);
  if (!group?.range) return children;
  return (
    <span className="flex items-center gap-2 text-(length:--text-nano) text-muted-foreground">
      <span className="tabular-nums">{formatDaySpan([group.range.start, group.range.end])}</span>
      <button
        type="button"
        onClick={() => group.setRange(null)}
        className="rounded-sm text-foreground underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Show all days
      </button>
    </span>
  );
}
