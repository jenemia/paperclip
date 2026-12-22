import { describe, expect, it } from "vitest";
import type { ProviderQuotaResult } from "@paperclipai/shared";
import {
  extractSubscriptionQuotaSummary,
  formatSubscriptionQuotaCompact,
  providerForAdapterType,
} from "./subscription-quota";

describe("subscription-quota", () => {
  it("maps local CLI adapter types to providers", () => {
    expect(providerForAdapterType("claude_local")).toBe("anthropic");
    expect(providerForAdapterType("codex_local")).toBe("openai");
    expect(providerForAdapterType("process")).toBeNull();
  });

  it("extracts 5h and weekly percentages for Claude and Codex", () => {
    const results: ProviderQuotaResult[] = [
      {
        provider: "anthropic",
        source: "claude-oauth",
        ok: true,
        windows: [
          { label: "Current session", usedPercent: 38, resetsAt: "2026-12-22T10:00:00Z", valueLabel: null },
          { label: "Current week (all models)", usedPercent: 15, resetsAt: "2026-12-28T19:00:00Z", valueLabel: null },
        ],
      },
      {
        provider: "openai",
        source: "codex-rpc",
        ok: true,
        windows: [
          { label: "5h limit", usedPercent: 36, resetsAt: "2026-12-22T06:35:27Z", valueLabel: null },
          { label: "Weekly limit", usedPercent: 24, resetsAt: "2026-12-27T20:19:10Z", valueLabel: null },
        ],
      },
    ];

    const claude = extractSubscriptionQuotaSummary(results, "anthropic");
    expect(claude?.fiveHour?.usedPercent).toBe(38);
    expect(claude?.weekly?.usedPercent).toBe(15);
    expect(formatSubscriptionQuotaCompact(claude)).toBe("5시간 38% · 주간 15%");

    const codex = extractSubscriptionQuotaSummary(results, "openai");
    expect(codex?.fiveHour?.usedPercent).toBe(36);
    expect(codex?.weekly?.usedPercent).toBe(24);
    expect(formatSubscriptionQuotaCompact(codex)).toBe("5시간 36% · 주간 24%");
  });
});
