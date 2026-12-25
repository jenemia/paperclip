import { Fragment, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { CostByAgentTask } from "@paperclipai/shared";
import { Link } from "@/lib/router";
import { costsApi } from "../api/costs";
import { COSTS_QUERY_STALE_TIME_MS } from "../lib/costs-queries";
import { queryKeys } from "../lib/queryKeys";
import { buildTokenGroups, sumTokenUsage, tokenTotal, type TokenGrouping, type TokenUsage } from "../lib/token-comparison";
import { cn, formatTokens } from "../lib/utils";
import { AgentIdentity } from "./AgentIdentity";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";

const WINDOW_MS = 24 * 60 * 60 * 1000;
const VISIBLE_GROUPS = 20;
const VISIBLE_CHILDREN = 5;

function Segmented<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex gap-1">
      {options.map((option) => (
        <Button
          key={option.value}
          type="button"
          size="sm"
          variant={option.value === value ? "secondary" : "ghost"}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </Button>
      ))}
    </div>
  );
}

function GroupLabel({ row, by }: { row: CostByAgentTask; by: TokenGrouping }) {
  if (by === "agent") {
    return row.agentId
      ? <span data-no-translate className="min-w-0"><AgentIdentity agent={{ id: row.agentId, name: row.agentName ?? row.agentId, appearance: row.agentAppearance }} size="sm" /></span>
      : <span>Paperclip services</span>;
  }
  if (!row.issueId) return <span className="text-muted-foreground">No task</span>;
  return (
    <Link
      to={`/issues/${row.issueIdentifier ?? row.issueId}`}
      title={row.issueTitle ?? undefined}
      data-no-translate
      className="flex min-w-0 items-baseline gap-2 hover:underline"
    >
      {row.issueIdentifier ? <span className="shrink-0 font-mono text-xs text-muted-foreground">{row.issueIdentifier}</span> : null}
      <span className="truncate">{row.issueTitle ?? row.issueId}</span>
    </Link>
  );
}

function UsageCells({ usage, max, total, includeCached, nested }: {
  usage: TokenUsage;
  max: number;
  total: number;
  includeCached: boolean;
  nested?: boolean;
}) {
  const value = tokenTotal(usage, includeCached);
  const segments = [
    { tokens: usage.inputTokens, color: "bg-token-input" },
    { tokens: usage.outputTokens, color: "bg-token-output" },
    ...(includeCached ? [{ tokens: usage.cachedInputTokens, color: "bg-token-cached" }] : []),
  ].filter((segment) => segment.tokens > 0);
  const numeric = "hidden px-3 py-1.5 text-right text-xs tabular-nums text-muted-foreground sm:table-cell";
  return (
    <>
      <td className="px-3 py-1.5">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <div
              aria-hidden
              className={cn("flex gap-0.5 overflow-hidden rounded-r-sm", nested ? "h-2" : "h-3")}
              style={{ width: `${max > 0 ? (value / max) * 100 : 0}%` }}
            >
              {segments.map((segment) => (
                <span key={segment.color} className={cn("min-w-px basis-0", segment.color)} style={{ flexGrow: segment.tokens }} />
              ))}
            </div>
          </div>
          <span className="w-16 shrink-0 text-right text-xs tabular-nums">{formatTokens(value)}</span>
        </div>
      </td>
      <td className={numeric}>{total > 0 ? `${((value / total) * 100).toFixed(1)}%` : "–"}</td>
      <td className={numeric}>{formatTokens(usage.inputTokens)}</td>
      <td className={numeric}>{formatTokens(usage.outputTokens)}</td>
      <td className={numeric}>{formatTokens(usage.cachedInputTokens)}</td>
      <td className={numeric}>{usage.runCount.toLocaleString()}</td>
    </>
  );
}

function Legend({ color, children }: { color: string; children: ReactNode }) {
  return <span className="inline-flex items-center gap-1.5"><span aria-hidden className={cn("size-2.5 rounded-xs", color)} /><span>{children}</span></span>;
}

/** Compares token usage over the last 24 hours, by agent or by task, whatever period the page shows. */
export function TokenComparisonCard({ companyId }: { companyId: string }) {
  const [by, setBy] = useState<TokenGrouping>("agent");
  const [cache, setCache] = useState<"exclude" | "include">("exclude");
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [showAll, setShowAll] = useState(false);
  const includeCached = cache === "include";

  const { data, error } = useQuery({
    queryKey: [...queryKeys.costs(companyId, undefined, "24h"), "by-agent-task"],
    queryFn: ({ signal }) => {
      const now = Date.now();
      return costsApi.byAgentTask(companyId, new Date(now - WINDOW_MS).toISOString(), new Date(now).toISOString(), { signal });
    },
    staleTime: COSTS_QUERY_STALE_TIME_MS,
    refetchInterval: COSTS_QUERY_STALE_TIME_MS,
    refetchOnWindowFocus: false,
  });

  const groups = useMemo(() => buildTokenGroups(data ?? [], by, includeCached), [data, by, includeCached]);
  const totals = useMemo(() => sumTokenUsage(data ?? []), [data]);
  const total = tokenTotal(totals, includeCached);
  const max = groups[0] ? tokenTotal(groups[0], includeCached) : 0;
  const visible = showAll ? groups : groups.slice(0, VISIBLE_GROUPS);
  const childBy: TokenGrouping = by === "agent" ? "task" : "agent";

  function toggle(key: string) {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  const heading = "hidden px-3 py-2 text-right font-medium sm:table-cell";
  return (
    <Card className="min-w-0 max-w-full gap-3 py-4">
      <CardHeader className="flex flex-wrap items-start justify-between gap-3 px-5">
        <div className="space-y-1">
          <CardTitle className="text-base">Token usage, last 24 hours</CardTitle>
          {data ? (
            <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
              <span><span>Total</span> <span className="tabular-nums">{formatTokens(total)}</span></span>
              <span><span>Cached input</span> <span className="tabular-nums">{formatTokens(totals.cachedInputTokens)}</span></span>
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-3">
          <Segmented
            label="Group tokens by"
            value={by}
            options={[{ value: "agent", label: "By agent" }, { value: "task", label: "By task" }]}
            onChange={(value) => { setBy(value); setExpanded(new Set()); setShowAll(false); }}
          />
          <Segmented
            label="Cached input"
            value={cache}
            options={[{ value: "exclude", label: "Without cache" }, { value: "include", label: "With cache" }]}
            onChange={setCache}
          />
        </div>
      </CardHeader>
      <CardContent className="min-w-0 space-y-2 px-5">
        {error ? (
          <p role={data ? "status" : "alert"} className={cn("text-sm", data ? "text-muted-foreground" : "text-destructive")}>
            {data ? "Token usage could not be refreshed. Showing the last loaded data." : "Token usage could not be loaded. Please try again shortly."}
          </p>
        ) : null}
        {!data ? (error ? null : <p role="status" className="text-sm text-muted-foreground">Loading token usage…</p>) : groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">No token usage in the last 24 hours.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
              <Legend color="bg-token-input">New input</Legend>
              <Legend color="bg-token-output">Output</Legend>
              {includeCached ? <Legend color="bg-token-cached">Cached input</Legend> : null}
            </div>
            <table aria-label="Token usage, last 24 hours" className="w-full table-fixed text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr className="border-b border-border">
                  <th scope="col" className="w-1/2 py-2 pr-3 text-left font-medium sm:w-1/4">{by === "agent" ? "Agent" : "Task"}</th>
                  <th scope="col" className="w-1/2 px-3 py-2 text-left font-medium sm:w-2/5">Tokens</th>
                  <th scope="col" className={heading}>% of total</th>
                  <th scope="col" className={heading}>New input</th>
                  <th scope="col" className={heading}>Output</th>
                  <th scope="col" className={heading}>Cached input</th>
                  <th scope="col" className={heading}>Runs</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((group) => {
                  const open = expanded.has(group.key);
                  const Chevron = open ? ChevronDown : ChevronRight;
                  // One leftover row would take the space of the row it replaces.
                  const cut = group.children.length > VISIBLE_CHILDREN + 1 ? VISIBLE_CHILDREN : group.children.length;
                  const rest = group.children.slice(cut);
                  const shared = { max, total, includeCached };
                  return (
                    <Fragment key={group.key}>
                      <tr>
                        <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                          <div className="flex min-w-0 items-center gap-1">
                            <Button type="button" variant="ghost" size="icon-xs" aria-expanded={open} aria-label={open ? "Hide breakdown" : "Show breakdown"} onClick={() => toggle(group.key)}>
                              <Chevron />
                            </Button>
                            <GroupLabel row={group.source} by={by} />
                          </div>
                        </th>
                        <UsageCells usage={group} {...shared} />
                      </tr>
                      {open ? group.children.slice(0, cut).map((child) => (
                        <tr key={child.key} className="bg-muted/50 text-xs">
                          <th scope="row" className="py-1.5 pr-3 pl-8 text-left font-normal"><GroupLabel row={child.source} by={childBy} /></th>
                          <UsageCells usage={child} {...shared} nested />
                        </tr>
                      )) : null}
                      {open && rest.length > 0 ? (
                        <tr className="bg-muted/50 text-xs">
                          <th scope="row" className="py-1.5 pr-3 pl-8 text-left font-normal text-muted-foreground">
                            <span>{childBy === "task" ? "Other tasks" : "Other agents"}</span> <span className="tabular-nums">({rest.length})</span>
                          </th>
                          <UsageCells usage={sumTokenUsage(rest)} {...shared} nested />
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            {groups.length > VISIBLE_GROUPS ? (
              <Button type="button" variant="ghost" size="sm" aria-expanded={showAll} onClick={() => setShowAll((value) => !value)}>
                <span>{showAll ? "Show fewer" : "Show all"}</span>{showAll ? null : <span className="tabular-nums">({groups.length})</span>}
              </Button>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}
