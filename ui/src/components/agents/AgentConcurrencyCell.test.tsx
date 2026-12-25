// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Agent } from "@paperclipai/shared";
import { AgentConcurrencyCell } from "./AgentConcurrencyCell";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const getConfiguration = vi.fn();
const update = vi.fn();

vi.mock("@/api/agents", () => ({
  agentsApi: {
    getConfiguration: (...args: unknown[]) => getConfiguration(...args),
    update: (...args: unknown[]) => update(...args),
  },
}));

function makeAgent(overrides: Partial<Agent> = {}) {
  return {
    id: "agent-1",
    companyId: "company-1",
    name: "Alpha",
    adapterType: "claude_local",
    adapterConfig: { model: "m" },
    runtimeConfig: { heartbeat: { maxConcurrentRuns: 3 } },
    ...overrides,
  } as Agent;
}

describe("AgentConcurrencyCell", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    getConfiguration.mockReset();
    update.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  function render(agent: Agent) {
    act(() => root.render(
      <QueryClientProvider client={new QueryClient()}>
        <AgentConcurrencyCell companyId="company-1" agent={agent} />
      </QueryClientProvider>,
    ));
  }

  const click = async (label: string) => {
    await act(async () => container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click());
  };

  function type(value: string) {
    const input = container.querySelector("input")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  it("saves the new limit on top of the freshly read configuration", async () => {
    getConfiguration.mockResolvedValue({
      configurationRevision: "rev-1",
      runtimeConfig: { aiConnection: { mode: "responsible_user" }, heartbeat: { enabled: true, maxConcurrentRuns: 3 } },
    });
    update.mockResolvedValue(makeAgent({ runtimeConfig: { heartbeat: { maxConcurrentRuns: 5 } } }));
    render(makeAgent());
    expect(container.textContent).toBe("3");

    await click("Edit concurrent runs for Alpha");
    type("5");
    await click("Save");

    await vi.waitFor(() => expect(update).toHaveBeenCalledWith("agent-1", {
      runtimeConfig: { aiConnection: { mode: "responsible_user" }, heartbeat: { enabled: true, maxConcurrentRuns: 5 } },
      expectedConfigurationRevision: "rev-1",
    }, "company-1"));
    await vi.waitFor(() => expect(container.querySelector("input")).toBeNull());
  });

  it("rejects values outside the enforced range", async () => {
    render(makeAgent());
    await click("Edit concurrent runs for Alpha");
    for (const value of ["0", "51", "1.5", ""]) {
      type(value);
      expect(container.querySelector<HTMLButtonElement>('[aria-label="Save"]')!.disabled).toBe(true);
    }
    expect(update).not.toHaveBeenCalled();
  });

  it("keeps the editor open and shows why a save failed", async () => {
    getConfiguration.mockRejectedValue(new Error("boom"));
    render(makeAgent());
    await click("Edit concurrent runs for Alpha");
    type("4");
    await click("Save");

    await vi.waitFor(() => expect(container.querySelector('[role="alert"]')).not.toBeNull());
    expect(container.querySelector("input")!.value).toBe("4");
    expect(update).not.toHaveBeenCalled();
  });

  it("shows the enforced value and offers no edit for single-run runners", () => {
    render(makeAgent({ adapterType: "paperclip_runner", adapterConfig: { provider: "muse" } }));
    expect(container.textContent).toBe("1");
    expect(container.querySelector("button")).toBeNull();
  });

  it("shows the default when unset and nothing when the configuration is hidden", () => {
    render(makeAgent({ runtimeConfig: {} }));
    expect(container.textContent).toBe("20");
    render(makeAgent({ adapterConfig: {}, runtimeConfig: {} }));
    expect(container.textContent).toBe("—");
  });
});
