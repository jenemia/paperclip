// @vitest-environment jsdom
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import type { AgentModelFallback } from "@paperclipai/shared";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AgentModelFallbackField } from "./AgentModelFallbackField";

vi.mock("../api/agents", () => ({ agentsApi: { adapterModels: vi.fn(async () => [{ id: "claude-x", label: "Claude X" }]) } }));

let root: Root;
afterEach(() => { flushSync(() => root.unmount()); document.body.innerHTML = ""; });

const settle = () => new Promise(resolve => setTimeout(resolve, 20));
async function choose(field: string, option: string) {
  flushSync(() => document.querySelector<HTMLElement>(`button[aria-label="${field}"]`)!.click());
  await settle();
  const match = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(el => el.textContent?.includes(option));
  expect(match, `${field}: ${option}`).toBeDefined();
  flushSync(() => match!.click());
  await settle();
}

async function render(value: AgentModelFallback | null) {
  const onChange = vi.fn();
  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  flushSync(() => root.render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TooltipProvider>
        <AgentModelFallbackField companyId="company" adapterType="gemini_local" primaryModels={[]} value={value} onChange={onChange} />
      </TooltipProvider>
    </QueryClientProvider>));
  await settle();
  return onChange;
}

it("saves a fallback only once both the harness and the model are chosen", async () => {
  const onChange = await render(null);
  expect(document.querySelector('button[aria-label="Fallback model"]')).toBeNull();
  await choose("Fallback harness", "Claude");
  expect(onChange).not.toHaveBeenCalled();
  await choose("Fallback model", "Claude X");
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ adapterType: "claude_local", model: "claude-x" });
});

it("removes a saved fallback", async () => {
  const onChange = await render({ adapterType: "claude_local", model: "claude-x" });
  await choose("Fallback harness", "No fallback");
  expect(onChange).toHaveBeenCalledExactlyOnceWith(undefined);
});

it("saves a thinking effort with the fallback", async () => {
  const onChange = await render({ adapterType: "claude_local", model: "claude-opus-5-6" });
  await choose("Fallback thinking effort", "Medium");
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ adapterType: "claude_local", model: "claude-opus-5-6", effort: "medium" });
});
