import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Coins, DollarSign, Gauge, PlayCircle, ReceiptText } from "lucide-react";
import type { CostByAgent, CostByAgentModel } from "@paperclipai/shared";
import { costsApi } from "../api/costs";
import { CostAmount } from "../components/CostAmount";
import { EmptyState } from "../components/EmptyState";
import { MetricCard } from "../components/MetricCard";
import { PageSkeleton } from "../components/PageSkeleton";
import { Button } from "@/components/ui/button";
import { useDateRange, PRESET_KEYS, PRESET_LABELS } from "../hooks/useDateRange";
import { costsByAgentModelQueryOptions, costsByAgentQueryOptions } from "../lib/costs-queries";
import { queryKeys } from "../lib/queryKeys";
import {
  extractSubscriptionQuotaSummary,
  formatQuotaResetTime,
  formatSubscriptionQuotaCompact,
  providerForAdapterType,
  type SubscriptionQuotaWindowMetric,
} from "../lib/subscription-quota";
import { billingTypeDisplayName, cn, formatCents, formatTokens, providerDisplayName } from "../lib/utils";

export function agentCostRow(rows: readonly CostByAgent[] | undefined, agentId: string): CostByAgent | null {
  return rows?.find((row) => row.agentId === agentId) ?? null;
}

export function agentModelCostRows(rows: readonly CostByAgentModel[] | undefined, agentId: string): CostByAgentModel[] {
  return (rows ?? [])
    .filter((row) => row.agentId === agentId)
    .sort((a, b) => b.costCents - a.costCents);
}

function quotaFillClass(usedPercent: number): string {
  if (usedPercent >= 90) return "bg-(--status-task-blocked)";
  if (usedPercent >= 70) return "bg-(--status-task-todo)";
  return "bg-primary/70";
}

function SubscriptionWindowCard({
  title,
  window,
  providerLabel,
}: {
  title: string;
  window: SubscriptionQuotaWindowMetric | null;
  providerLabel: string;
}) {
  const percent = window?.usedPercent ?? null;
  const resetText = formatQuotaResetTime(window?.resetsAt ?? null);
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3.5" data-no-translate>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-medium text-muted-foreground">{title}</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
            {percent != null ? `${percent}%` : "–"}
          </div>
        </div>
        <Gauge className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      </div>
      <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full transition-all duration-200", percent != null ? quotaFillClass(percent) : "bg-muted-foreground/30")}
          style={{ width: `${percent != null ? Math.max(0, Math.min(100, percent)) : 0}%` }}
        />
      </div>
      <div className="mt-1.5 text-xs text-muted-foreground">
        {resetText ?? `${providerLabel} 구독 한도`}
      </div>
    </div>
  );
}

export function AgentCostsPanel({
  agentId,
  agentName,
  companyId,
  adapterType,
}: {
  agentId: string;
  agentName: string;
  companyId: string;
  adapterType?: string | null;
}) {
  const { preset, setPreset, customFrom, setCustomFrom, customTo, setCustomTo, from, to, customReady } = useDateRange();
  const reportFrom = ["custom", "mtd", "ytd"].includes(preset) ? from || undefined : undefined;
  const reportTo = preset === "custom" ? to || undefined : preset;
  const enabled = Boolean(companyId) && customReady;
  const byAgentQuery = useQuery({
    ...costsByAgentQueryOptions(companyId, reportFrom, reportTo, from || undefined, to || undefined),
    enabled,
  });
  const byAgentModelQuery = useQuery({
    ...costsByAgentModelQueryOptions(companyId, reportFrom, reportTo, from || undefined, to || undefined),
    enabled,
  });
  const subscriptionProvider = providerForAdapterType(adapterType);
  const quotaWindowsQuery = useQuery({
    queryKey: queryKeys.usageQuotaWindows(companyId),
    queryFn: ({ signal }) => costsApi.quotaWindows(companyId, { signal }),
    enabled: Boolean(companyId) && Boolean(subscriptionProvider),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const row = useMemo(() => agentCostRow(byAgentQuery.data, agentId), [byAgentQuery.data, agentId]);
  const models = useMemo(() => agentModelCostRows(byAgentModelQuery.data, agentId), [byAgentModelQuery.data, agentId]);
  const subscriptionSummary = useMemo(
    () => extractSubscriptionQuotaSummary(quotaWindowsQuery.data, subscriptionProvider),
    [quotaWindowsQuery.data, subscriptionProvider],
  );
  const hasSubscriptionQuota = Boolean(subscriptionSummary?.ok);
  const isLoading = byAgentQuery.isLoading || byAgentModelQuery.isLoading;
  const loadError =
    (!byAgentQuery.data ? byAgentQuery.error : null) ??
    (!byAgentModelQuery.data ? byAgentModelQuery.error : null);
  const totalTokens = useMemo(
    () => (row ? row.inputTokens + row.cachedInputTokens + row.outputTokens : 0),
    [row],
  );

  return (
    <div className="space-y-5">
      {hasSubscriptionQuota && subscriptionSummary ? (
        <section className="space-y-2.5" aria-label="CLI subscription usage" data-no-translate>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium text-foreground">
              {subscriptionSummary.providerLabel} 구독 사용량
            </h3>
            <span className="text-xs text-muted-foreground">5시간 · 주간 한도 기준</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <SubscriptionWindowCard
              title="5시간 사용량"
              window={subscriptionSummary.fiveHour}
              providerLabel={subscriptionSummary.providerLabel}
            />
            <SubscriptionWindowCard
              title="주간 사용량"
              window={subscriptionSummary.weekly}
              providerLabel={subscriptionSummary.providerLabel}
            />
          </div>
        </section>
      ) : null}

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Cost period">
        {PRESET_KEYS.map((key) => (
          <Button key={key} variant={preset === key ? "secondary" : "ghost"} size="sm" onClick={() => setPreset(key)} aria-pressed={preset === key}>
            {PRESET_LABELS[key]}
          </Button>
        ))}
      </div>
      {preset === "custom" ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-3">
          <input type="date" aria-label="From" value={customFrom} onChange={(event) => setCustomFrom(event.target.value)} className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground" />
          <span className="text-sm text-muted-foreground">to</span>
          <input type="date" aria-label="To" value={customTo} onChange={(event) => setCustomTo(event.target.value)} className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground" />
        </div>
      ) : null}
      {!customReady ? (
        <p className="text-sm text-muted-foreground">Select a start and end date to load data.</p>
      ) : isLoading ? (
        <PageSkeleton variant="costs" />
      ) : loadError ? (
        <p role="alert" className="text-sm text-destructive">{agentName}'s costs could not be loaded. Please try again shortly.</p>
      ) : !row ? (
        hasSubscriptionQuota ? null : <EmptyState icon={DollarSign} message={`No cost events for ${agentName} in this period.`} />
      ) : (
        <>
          <div className={cn("grid gap-3", hasSubscriptionQuota ? "sm:grid-cols-2" : "sm:grid-cols-3")}>
            {!hasSubscriptionQuota ? (
              <MetricCard appearance="card" icon={ReceiptText} value={formatCents(row.costCents)} label="Spend" description={`${row.eventCount} ledger events`} />
            ) : null}
            <MetricCard appearance="card" icon={Coins} value={formatTokens(totalTokens)} label="Tokens" description={`in ${formatTokens(row.inputTokens + row.cachedInputTokens)} (${formatTokens(row.cachedInputTokens)} cached) · out ${formatTokens(row.outputTokens)}`} />
            <MetricCard appearance="card" icon={PlayCircle} value={row.apiRunCount + row.subscriptionRunCount} label="Runs" description={`${row.apiRunCount} api · ${row.subscriptionRunCount} subscription`} />
          </div>
          <section className="space-y-3" aria-labelledby="agent-cost-models-heading">
            <h3 id="agent-cost-models-heading" className="text-sm font-medium text-foreground">By model</h3>
            {models.length === 0 ? (
              <p className="text-sm text-muted-foreground">No model breakdown for this period.</p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {models.map((model) => {
                  const share = row.costCents > 0 ? Math.round((model.costCents / row.costCents) * 100) : 0;
                  const modelQuota = model.billingType !== "metered_api"
                    ? extractSubscriptionQuotaSummary(quotaWindowsQuery.data, model.provider)
                    : null;
                  const modelQuotaCompact = formatSubscriptionQuotaCompact(modelQuota?.ok ? modelQuota : null);
                  return (
                    <li key={`${model.provider}:${model.model}:${model.billingType}`} className="flex flex-col gap-2 px-4 py-3 text-sm sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="truncate text-foreground">
                          {providerDisplayName(model.provider)}
                          <span className="mx-1 text-muted-foreground">/</span>
                          <span className="font-mono">{model.model}</span>
                        </div>
                        <div className="truncate text-xs text-muted-foreground">
                          {providerDisplayName(model.biller)} · {billingTypeDisplayName(model.billingType)}
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        {modelQuotaCompact ? (
                          <div className="font-medium text-foreground" data-no-translate>
                            {modelQuotaCompact}
                          </div>
                        ) : (
                          <CostAmount
                            costCents={model.costCents}
                            eventCount={model.eventCount}
                            estimatedEventCount={model.estimatedEventCount}
                            suffix={<span className="ml-1 font-normal text-muted-foreground">({share}%)</span>}
                          />
                        )}
                        <div className="text-xs text-muted-foreground">
                          {formatTokens(model.inputTokens + model.cachedInputTokens + model.outputTokens)} tok
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
