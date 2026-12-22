import { useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { QueryClient, QueryClientContext, useQuery } from "@tanstack/react-query";
import { sidebarPreferencesApi } from "@/api/sidebarPreferences";
import { queryKeys } from "@/lib/queryKeys";
export { projectPinKey } from "@/lib/navigation-pin-keys";

const UPDATED = "paperclip:pinned-navigation-updated";
const EMPTY = "[]";
const DEFAULT_PINS = JSON.stringify(["/projects", "/agents/all"]);
const memoryStore = new Map<string, string>();

let detachedClient: QueryClient | null = null;
function getDetachedClient(): QueryClient {
  detachedClient ??= new QueryClient();
  return detachedClient;
}

function read(key: string | null) {
  if (!key) return EMPTY;
  try {
    const stored = localStorage.getItem(key);
    if (stored !== null) return stored;
  } catch {
    // Fall back to in-memory cache when browser storage is restricted (e.g. third-party iframe).
  }
  return memoryStore.get(key) ?? DEFAULT_PINS;
}

function writeLocal(key: string, serialized: string): boolean {
  memoryStore.set(key, serialized);
  let persistedLocally = false;
  try {
    localStorage.setItem(key, serialized);
    persistedLocally = true;
  } catch {
    // Server persistence handles cross-reload durability when localStorage is blocked.
  }
  window.dispatchEvent(new CustomEvent(UPDATED, { detail: key }));
  return persistedLocally;
}

function parse(value: string): string[] {
  try {
    const entries: unknown = JSON.parse(value);
    return Array.isArray(entries) ? [...new Set(entries.filter((entry): entry is string => typeof entry === "string"))] : [];
  } catch { return []; }
}

/** Personal navigation preference, synced to server preferences with localStorage cache. */
export function usePinnedNavigation(userId: string | null | undefined) {
  const key = userId ? `paperclip.coordinator.pinned-nav.v1:${encodeURIComponent(userId)}` : null;
  const contextClient = useContext(QueryClientContext);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);

  const serverQuery = useQuery(
    {
      queryKey: queryKeys.sidebarPreferences.pinnedNav(userId ?? ""),
      queryFn: () => sidebarPreferencesApi.getPinnedNav(),
      enabled: !!userId && contextClient != null,
      staleTime: 60_000,
      refetchOnWindowFocus: false,
      retry: false,
    },
    contextClient ?? getDetachedClient(),
  );

  useEffect(() => {
    if (!key || !serverQuery.isSuccess) return;
    if (serverQuery.data.pinnedKeys === null) return;
    const serialized = JSON.stringify(serverQuery.data.pinnedKeys);
    if (read(key) !== serialized) {
      writeLocal(key, serialized);
    }
  }, [key, serverQuery.isSuccess, serverQuery.data]);

  const subscribe = useCallback((notify: () => void) => {
    const storage = (event: StorageEvent) => { if (event.key === key || event.key === null) notify(); };
    const updated = (event: Event) => { if ((event as CustomEvent<string>).detail === key) notify(); };
    window.addEventListener("storage", storage);
    window.addEventListener(UPDATED, updated);
    return () => { window.removeEventListener("storage", storage); window.removeEventListener(UPDATED, updated); };
  }, [key]);
  const snapshot = useSyncExternalStore(subscribe, () => read(key), () => EMPTY);
  const pins = useMemo(() => parse(snapshot), [snapshot]);

  const keys = useMemo(() => new Set(pins), [pins]);

  function save(next: string[]) {
    if (!key) return;
    const serialized = JSON.stringify(next);
    const localSaved = writeLocal(key, serialized);
    if (localSaved) {
      setFailure(null);
    }
    if (contextClient && userId) {
      const queryKey = queryKeys.sidebarPreferences.pinnedNav(userId);
      void contextClient.cancelQueries({ queryKey });
      contextClient.setQueryData(queryKey, { pinnedKeys: next, updatedAt: new Date() });
      void sidebarPreferencesApi.updatePinnedNav({ pinnedKeys: next })
        .then((saved) => {
          setFailure(null);
          contextClient.setQueryData(queryKey, saved);
        })
        .catch(() => {
          if (!localSaved) {
            setFailure({ key, message: "Couldn’t save pinned items. Allow browser storage and try again." });
          }
        });
    } else if (!localSaved) {
      setFailure({ key, message: "Couldn’t save pinned items. Allow browser storage and try again." });
    }
  }

  function toggle(to: string) {
    if (!key) return;
    const current = parse(read(key));
    save(current.includes(to) ? current.filter(entry => entry !== to) : [...current, to]);
  }

  function reorder(visibleOrder: string[]) {
    if (!key) return;
    const current = parse(read(key));
    const currentKeys = new Set(current);
    const ordered = [...new Set(visibleOrder)].filter(entry => currentKeys.has(entry));
    const visible = new Set(ordered);
    let index = 0;
    save(current.map(entry => visible.has(entry) ? ordered[index++] : entry));
  }

  return { pins, keys, toggle, reorder, canPin: !!key, error: failure?.key === key ? failure.message : null };
}
