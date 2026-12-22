// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { sidebarPreferencesApi } from "@/api/sidebarPreferences";
import { usePinnedNavigation } from "./usePinnedNavigation";

it("reorders hundreds of pins without nested scans and preserves hidden-company slots", async () => {
  const key = "paperclip.coordinator.pinned-nav.v1:pin-review";
  const visible = Array.from({ length: 500 }, (_, index) => `agent-chat:company:agent-${index}`);
  const hidden = "agent-chat:other-company:hidden";
  localStorage.setItem(key, JSON.stringify([...visible.slice(0, 250), hidden, ...visible.slice(250)]));
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host);
  let navigation!: ReturnType<typeof usePinnedNavigation>;
  function Harness() { navigation = usePinnedNavigation("pin-review"); return null; }
  const original = Array.prototype.includes;
  let scanned = 0;
  const includes = vi.spyOn(Array.prototype, "includes").mockImplementation(function (this: unknown[], value: unknown, from?: number) {
    if (this.length >= 500 && typeof value === "string" && value.startsWith("agent-chat:")) {
      scanned += this.length;
      if (scanned > visible.length * 3) throw new Error("Pin reordering scans growing lists repeatedly");
    }
    return original.call(this, value, from);
  });
  try {
    await act(async () => root.render(<Harness />));
    const before = navigation.pins;
    await act(async () => root.render(<Harness />));
    expect(navigation.pins).toBe(before);
    await act(async () => navigation.reorder([...visible].reverse()));
    const saved = JSON.parse(localStorage.getItem(key)!);
    expect(saved[250]).toBe(hidden);
    expect(saved.filter((entry: string) => entry !== hidden)).toEqual([...visible].reverse());
    expect(scanned).toBeLessThanOrEqual(visible.length * 3);
  } finally {
    includes.mockRestore();
    await act(async () => root.unmount());
    host.remove(); localStorage.removeItem(key);
  }
});

it("defaults to Projects and Agents and persists pin changes to the server", async () => {
  const userId = "pin-server-sync";
  const key = `paperclip.coordinator.pinned-nav.v1:${encodeURIComponent(userId)}`;
  localStorage.removeItem(key);
  const getSpy = vi.spyOn(sidebarPreferencesApi, "getPinnedNav").mockResolvedValue({
    pinnedKeys: null,
    updatedAt: null,
  });
  const updateSpy = vi.spyOn(sidebarPreferencesApi, "updatePinnedNav").mockImplementation(async ({ pinnedKeys }) => ({
    pinnedKeys,
    updatedAt: new Date(),
  }));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host);
  let navigation!: ReturnType<typeof usePinnedNavigation>;
  function Harness() { navigation = usePinnedNavigation(userId); return null; }
  try {
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <Harness />
        </QueryClientProvider>,
      );
    });
    expect(navigation.pins).toEqual(["/projects", "/agents/all"]);

    await act(async () => navigation.toggle("/routines"));
    expect(navigation.pins).toEqual(["/projects", "/agents/all", "/routines"]);
    expect(updateSpy).toHaveBeenCalledWith({ pinnedKeys: ["/projects", "/agents/all", "/routines"] });
  } finally {
    getSpy.mockRestore();
    updateSpy.mockRestore();
    await act(async () => root.unmount());
    host.remove();
    localStorage.removeItem(key);
  }
});
