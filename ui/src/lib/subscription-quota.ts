import type { ProviderQuotaResult, QuotaWindow } from "@paperclipai/shared";

export interface SubscriptionQuotaWindowMetric {
  label: string;
  usedPercent: number;
  resetsAt: string | null;
  detail: string | null;
}

export interface SubscriptionQuotaSummary {
  provider: string;
  providerLabel: string;
  source: string | null;
  fiveHour: SubscriptionQuotaWindowMetric | null;
  weekly: SubscriptionQuotaWindowMetric | null;
  ok: boolean;
  error: string | null;
  result: ProviderQuotaResult | null;
}

function normalizeLabel(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

const FIVE_HOUR_LABELS = new Set([
  "currentsession",
  "5hlimit",
  "5hourwindow",
  "5hourlimit",
  "5h",
]);

const WEEKLY_LABELS = new Set([
  "currentweekallmodels",
  "weeklylimit",
  "weekly",
  "7d",
]);

export function providerForAdapterType(adapterType: string | null | undefined): string | null {
  if (!adapterType) return null;
  const normalized = adapterType.toLowerCase();
  if (normalized === "claude_local" || normalized.includes("claude") || normalized === "anthropic") {
    return "anthropic";
  }
  if (normalized === "codex_local" || normalized.includes("codex") || normalized === "openai") {
    return "openai";
  }
  if (normalized === "gemini_local" || normalized.includes("antigravity") || normalized.includes("agy") || normalized === "google") {
    return "antigravity";
  }
  return null;
}

export function subscriptionProviderLabel(provider: string): string {
  switch (provider) {
    case "anthropic":
      return "Claude CLI";
    case "openai":
      return "Codex CLI";
    case "antigravity":
      return "Antigravity (agy)";
    default:
      return provider;
  }
}

function pickWindow(windows: readonly QuotaWindow[], targets: ReadonlySet<string>): SubscriptionQuotaWindowMetric | null {
  const match = windows.find((window) => targets.has(normalizeLabel(window.label)) && window.usedPercent != null);
  if (!match || match.usedPercent == null) return null;
  return {
    label: match.label,
    usedPercent: Math.round(match.usedPercent),
    resetsAt: match.resetsAt ?? null,
    detail: match.detail ?? null,
  };
}

export function extractSubscriptionQuotaSummary(
  results: readonly ProviderQuotaResult[] | undefined,
  provider: string | null,
): SubscriptionQuotaSummary | null {
  if (!provider || !results || results.length === 0) return null;
  const matching = results.filter((item) => item.provider === provider);
  if (matching.length === 0) return null;
  const preferred =
    matching.find((item) => item.ok && item.windows.length > 0) ??
    matching.find((item) => item.ok) ??
    matching[0]!;

  const fiveHour = pickWindow(preferred.windows, FIVE_HOUR_LABELS);
  const weekly = pickWindow(preferred.windows, WEEKLY_LABELS);

  return {
    provider,
    providerLabel: subscriptionProviderLabel(provider),
    source: preferred.source ?? null,
    fiveHour,
    weekly,
    ok: preferred.ok && (fiveHour != null || weekly != null),
    error: preferred.error ?? null,
    result: preferred,
  };
}

export function extractAllSubscriptionQuotaSummaries(
  results: readonly ProviderQuotaResult[] | undefined,
): SubscriptionQuotaSummary[] {
  if (!results || results.length === 0) return [];
  const providerOrder = ["anthropic", "openai", "antigravity"];
  const providers = [...new Set(results.map((item) => item.provider))].sort((a, b) => {
    const aIdx = providerOrder.indexOf(a);
    const bIdx = providerOrder.indexOf(b);
    return (aIdx === -1 ? providerOrder.length : aIdx) - (bIdx === -1 ? providerOrder.length : bIdx) || a.localeCompare(b);
  });
  return providers
    .map((provider) => extractSubscriptionQuotaSummary(results, provider))
    .filter((summary): summary is SubscriptionQuotaSummary => Boolean(summary?.ok));
}

export function formatSubscriptionQuotaCompact(summary: SubscriptionQuotaSummary | null): string | null {
  if (!summary || (!summary.fiveHour && !summary.weekly)) return null;
  const parts: string[] = [];
  if (summary.fiveHour) parts.push(`5시간 ${summary.fiveHour.usedPercent}%`);
  if (summary.weekly) parts.push(`주간 ${summary.weekly.usedPercent}%`);
  return parts.join(" · ");
}

export function formatQuotaResetTime(resetsAt: string | null): string | null {
  if (!resetsAt) return null;
  const date = new Date(resetsAt);
  if (Number.isNaN(date.getTime())) return null;
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const formatted = sameDay
    ? date.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false })
    : date.toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  return `${formatted} 초기화`;
}
