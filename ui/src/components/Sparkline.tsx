import { CHART_HEIGHT, CHART_WIDTH, chartDomain, linePath, scaleLinear, yFor } from "@/lib/metric-charts";

/**
 * A small trend line without axes, for the space under a metric. The caption
 * names what the line counts, because it can differ from the number above it.
 */
export function Sparkline({ values, caption }: { values: readonly number[]; caption: string }) {
  if (values.length < 2 || values.every((value) => value === 0)) return null;
  const domain = chartDomain(values, [], { zeroBased: true });
  const x = scaleLinear({ min: 0, max: values.length - 1 }, [0, CHART_WIDTH]);
  const points = values.map((value, index) => ({ x: x(index), y: yFor(domain, value) }));
  return (
    <div className="mt-2 max-w-40" data-sparkline="">
      <svg
        viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
        preserveAspectRatio="none"
        className="block h-6 w-full overflow-visible"
        aria-hidden="true"
        focusable="false"
      >
        <path
          d={linePath(points)}
          fill="none"
          className="stroke-foreground"
          strokeWidth={1.5}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <p className="mt-1 text-(length:--text-nano) text-muted-foreground">{caption}</p>
      <span className="sr-only" data-no-translate="">{values.join(", ")}</span>
    </div>
  );
}
