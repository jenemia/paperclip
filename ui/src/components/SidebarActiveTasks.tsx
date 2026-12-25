import { useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, Pencil, RefreshCw } from "lucide-react";
import type { Issue } from "@paperclipai/shared";
import { agentsApi } from "@/api/agents";
import { issuesApi } from "@/api/issues";
import { queryKeys } from "@/lib/queryKeys";
import { useLiveSidebarTasks } from "@/hooks/useLiveSidebarTasks";
import {
  isTaskFocusedWarmupRoute,
  useRecentTaskOpenWarmup,
} from "@/hooks/useRecentTaskOpenWarmup";
import { useAccountIdentity } from "@/api/companies-query";
import { useOptionalToastActions } from "@/context/ToastContext";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { StatusIcon } from "./StatusIcon";
import { SidebarSection } from "./SidebarSection";
import { RecentTaskNavItem } from "./RecentTaskNavItem";
import { useLocation } from "@/lib/router";
import { taskStatusIconProps } from "@/lib/task-status-presentation";

const TASK_MENU_ITEM_CLASS =
  "h-(--profile-popover-row-height) gap-(--profile-popover-row-gap) rounded-lg px-2.5 py-0 text-(length:--text-compact) font-medium leading-(--profile-popover-label-line-height) focus:bg-accent/50 focus:text-foreground";
const RESTART_WAKE_RETRY_STORAGE_SUFFIX = ":restart-wake-retry";
/** Server cap for one `ids` list request, and plenty for a sidebar. */
const ACTIVE_TASK_LIMIT = 100;

function restartWakeRetryStorageKey(companyId: string, userId: string | null) {
  // The key predates this list; keeping it preserves retries that are still pending.
  return `paperclip.recentTasks:${companyId}:${userId ?? "__local_board__"}${RESTART_WAKE_RETRY_STORAGE_SUFFIX}`;
}

function readRestartWakeRetryIssueIds(storageKey: string | null) {
  if (!storageKey) return new Set<string>();
  try {
    const parsed = JSON.parse(window.localStorage.getItem(storageKey) ?? "[]") as unknown;
    return new Set(Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : []);
  } catch {
    return new Set<string>();
  }
}

function setRestartWakeRetryPending(storageKey: string | null, issueId: string, pending: boolean) {
  if (!storageKey) return;
  const issueIds = readRestartWakeRetryIssueIds(storageKey);
  if (pending) issueIds.add(issueId);
  else issueIds.delete(issueId);
  try {
    if (issueIds.size > 0) window.localStorage.setItem(storageKey, JSON.stringify([...issueIds]));
    else window.localStorage.removeItem(storageKey);
  } catch {
    // The task list remains usable when browser storage is unavailable.
  }
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message.trim() ? error.message : fallback;
}

/**
 * Tasks being worked on now: those with a live (running or queued) run in any
 * status, plus every `in_progress` task. Running ones come first; otherwise the
 * newest task leads, so rows do not jump around while agents post updates.
 */
function useActiveTasks(companyId: string, userId: string | null, liveIssueIds: ReadonlySet<string>) {
  const scope = userId ?? "__local_board__";
  // Nested under the company task list so live task updates refresh both reads.
  const baseKey = [...queryKeys.issues.list(companyId), "sidebar-active", scope] as const;
  const filters = { projection: "rows", includeReadState: true, includeRoutineExecutions: true, limit: ACTIVE_TASK_LIMIT } as const;
  const liveIds = [...liveIssueIds].sort().slice(0, ACTIVE_TASK_LIMIT);

  const inProgress = useQuery({
    queryKey: [...baseKey, "in-progress"],
    queryFn: ({ signal }) => issuesApi.listCompact(companyId, {
      ...filters, status: "in_progress", sortField: "updated", sortDir: "desc",
    }, { signal }),
  });
  const running = useQuery({
    queryKey: [...baseKey, "live", liveIds],
    queryFn: ({ signal }) => issuesApi.listCompact(companyId, { ...filters, ids: liveIds }, { signal }),
    enabled: liveIds.length > 0,
    // Keep rows in place while a changed set of runs loads.
    placeholderData: (previous, previousQuery) => previousQuery?.queryKey[1] === companyId
      && previousQuery?.queryKey[3] === scope ? previous : undefined,
  });

  const confirmed = useMemo(() => {
    const byId = new Map<string, Issue>();
    const runningRows = liveIds.length > 0 ? running.data ?? [] : [];
    for (const task of [...(inProgress.data ?? []), ...runningRows] as Issue[]) byId.set(task.id, task);
    return [...byId.values()];
  }, [inProgress.data, running.data, liveIds.length]);
  const current = useLiveSidebarTasks(companyId, confirmed);
  const tasks = [...current.values()]
    // A task that left `in_progress` drops out as soon as its run has ended.
    .filter((task) => task.status === "in_progress" || liveIssueIds.has(task.id))
    .sort((a, b) => Number(liveIssueIds.has(b.id)) - Number(liveIssueIds.has(a.id))
      || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  return {
    tasks,
    isPending: inProgress.isPending || (liveIds.length > 0 && running.isPending),
    error: inProgress.error ?? running.error,
  };
}

export function SidebarActiveTasks({
  companyId,
  liveIssueIds,
}: {
  companyId: string | null | undefined;
  liveIssueIds: ReadonlySet<string>;
}) {
  const { userId, settled } = useAccountIdentity();

  if (!companyId || !settled) return null;

  return (
    <ActiveTasksList
      key={`${companyId}:${userId ?? "__local_board__"}`}
      companyId={companyId}
      userId={userId}
      liveIssueIds={liveIssueIds}
    />
  );
}

function ActiveTasksList({
  companyId,
  userId,
  liveIssueIds,
}: {
  companyId: string;
  userId: string | null;
  liveIssueIds: ReadonlySet<string>;
}) {
  const { tasks, isPending, error } = useActiveTasks(companyId, userId, liveIssueIds);
  const { pathname } = useLocation();
  const warmupNavigationKey = pathname.replace(/^(\/[^/]+)?\/chats(?:\/.*)?$/, "$1/chats");
  const queryClient = useQueryClient();
  const toastActions = useOptionalToastActions();
  const [renameEntry, setRenameEntry] = useState<Issue | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [pendingAction, setPendingAction] = useState<"rename" | "pause" | null>(null);
  const restartRetryStorageKey = restartWakeRetryStorageKey(companyId, userId);
  const isTaskFocusedRoute = isTaskFocusedWarmupRoute(pathname);
  useRecentTaskOpenWarmup({
    companyId,
    userId,
    tasks,
    navigationKey: warmupNavigationKey,
    enabled: isTaskFocusedRoute,
  });

  const refreshIssueQueries = async (issueId: string) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.issues.detail(issueId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.issues.list(companyId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.issues.activity(issueId) }),
    ]);
  };

  const beginRename = (entry: Issue) => {
    setRenameEntry(entry);
    setRenameValue(entry.title);
  };

  const submitRename = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextTitle = renameValue.trim();
    if (!renameEntry || !nextTitle || nextTitle === renameEntry.title) {
      setRenameEntry(null);
      return;
    }

    setPendingAction("rename");
    try {
      const updated = await issuesApi.update(renameEntry.id, { title: nextTitle });
      queryClient.setQueryData(queryKeys.issues.detail(renameEntry.id), updated);
      await refreshIssueQueries(renameEntry.id);
      setRenameEntry(null);
      toastActions?.pushToast({ title: "Task renamed", tone: "success" });
    } catch (error) {
      toastActions?.pushToast({
        title: "Task rename failed",
        body: errorMessage(error, "Unable to rename this task."),
        tone: "error",
      });
    } finally {
      setPendingAction(null);
    }
  };

  const toggleTaskPause = async (entry: Issue) => {
    setPendingAction("pause");
    try {
      const state = await issuesApi.getTreeControlState(entry.id);
      if (state.activePauseHold?.isRoot) {
        const restartIssue = await issuesApi.get(entry.id);
        setRestartWakeRetryPending(restartRetryStorageKey, entry.id, true);
        await issuesApi.releaseTreeHold(entry.id, state.activePauseHold.holdId, {
          reason: "Restarted from Active Tasks.",
        });
        if (restartIssue.assigneeAgentId) {
          const wakeResult = await agentsApi.wakeup(
            restartIssue.assigneeAgentId,
            {
              source: "assignment",
              triggerDetail: "manual",
              reason: "active_task_restart",
              payload: { issueId: restartIssue.id },
            },
            restartIssue.companyId,
          );
          if (!("id" in wakeResult)) {
            throw new Error(wakeResult.message ?? "The assignee wake was skipped.");
          }
        }
        setRestartWakeRetryPending(restartRetryStorageKey, entry.id, false);
        toastActions?.pushToast({ title: "Task restarted", tone: "success" });
      } else if (state.activePauseHold) {
        throw new Error("This task is paused by a parent task. Restart it from the pause root.");
      } else if (readRestartWakeRetryIssueIds(restartRetryStorageKey).has(entry.id)) {
        const restartIssue = await issuesApi.get(entry.id);
        if (restartIssue.assigneeAgentId) {
          const wakeResult = await agentsApi.wakeup(
            restartIssue.assigneeAgentId,
            {
              source: "assignment",
              triggerDetail: "manual",
              reason: "active_task_restart_retry",
              payload: { issueId: restartIssue.id },
            },
            restartIssue.companyId,
          );
          if (!("id" in wakeResult)) {
            throw new Error(wakeResult.message ?? "The assignee wake was skipped.");
          }
        }
        setRestartWakeRetryPending(restartRetryStorageKey, entry.id, false);
        toastActions?.pushToast({ title: "Task restarted", tone: "success" });
      } else {
        await issuesApi.createTreeHold(entry.id, {
          mode: "pause",
          reason: "Paused from Active Tasks.",
          releasePolicy: { strategy: "manual" },
        });
        toastActions?.pushToast({ title: "Task paused", tone: "success" });
      }
      await queryClient.invalidateQueries({
        queryKey: ["issues", "tree-control-state", entry.id],
      });
      await queryClient.invalidateQueries({ queryKey: queryKeys.issues.summaries(companyId) });
    } catch (error) {
      toastActions?.pushToast({
        title: "Task pause update failed",
        body: errorMessage(error, "Unable to pause or restart this task."),
        tone: "error",
      });
    } finally {
      setPendingAction(null);
    }
  };

  const renderTaskRow = (entry: Issue) => (
  <div key={entry.id} className="sidebar-action-row group/active-task relative">
    <RecentTaskNavItem
      task={entry}
      label={entry.title}
      iconNode={entry.displayStatus === "monitoring" && !liveIssueIds.has(entry.id) ? <StatusIcon {...taskStatusIconProps(entry)} /> : undefined}
      trailing={entry.status === "in_review" && entry.externalConversationState === "waiting"
        ? <span className="text-xs text-muted-foreground">Idle</span> : undefined}
      className="sidebar-action-link pointer-coarse:pr-8"
      liveCount={liveIssueIds.has(entry.id) ? 1 : undefined}
    />
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`More actions for ${entry.title}`}
          className="sidebar-action-menu absolute right-2 top-(--pct-50) z-10 -translate-y-(--pct-50) text-muted-foreground pointer-events-none opacity-0 transition-opacity hover:bg-sidebar-accent dark:hover:bg-sidebar-accent hover:text-foreground focus-visible:pointer-events-auto focus-visible:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100 pointer-coarse:before:hidden group-hover/active-task:pointer-events-auto group-hover/active-task:opacity-100 group-focus-within/active-task:pointer-events-auto group-focus-within/active-task:opacity-100 data-[state=open]:pointer-events-auto data-[state=open]:bg-sidebar-accent data-[state=open]:text-foreground data-[state=open]:opacity-100"
        >
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="right"
        align="start"
        className="w-(--profile-popover-width) rounded-xl p-1.5 shadow-(--shadow-profile-popover)"
      >
        <DropdownMenuItem
          className={TASK_MENU_ITEM_CLASS}
          onSelect={() => beginRename(entry)}
        >
          <Pencil aria-hidden="true" />
          Rename
        </DropdownMenuItem>
        <DropdownMenuItem
          className={TASK_MENU_ITEM_CLASS}
          disabled={pendingAction !== null}
          onSelect={() => void toggleTaskPause(entry)}
        >
          <RefreshCw aria-hidden="true" />
          Pause/Restart
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  </div>
  );

  return (
    <>
      <SidebarSection label="Active Tasks">
        {tasks.map(renderTaskRow)}
        {tasks.length === 0 ? (
          error ? <p className="px-3 py-2 text-xs text-muted-foreground" role="alert">Couldn’t load tasks.</p>
            : isPending ? <p className="px-3 py-2 text-xs text-muted-foreground" role="status">Loading tasks…</p>
              : <p className="px-3 py-2 text-xs text-muted-foreground">No active tasks.</p>
        ) : null}
      </SidebarSection>

      <Dialog
        open={renameEntry !== null}
        onOpenChange={(open) => {
          if (!open && pendingAction !== "rename") setRenameEntry(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <form className="grid gap-4" onSubmit={(event) => void submitRename(event)}>
            <DialogHeader>
              <DialogTitle>Rename task</DialogTitle>
              <DialogDescription>Choose a short, clear name for this task.</DialogDescription>
            </DialogHeader>
            <Input
              autoFocus
              aria-label="Task name"
              value={renameValue}
              disabled={pendingAction === "rename"}
              onChange={(event) => setRenameValue(event.target.value)}
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={pendingAction === "rename"}
                onClick={() => setRenameEntry(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={pendingAction === "rename" || !renameValue.trim()}
              >
                {pendingAction === "rename" ? "Saving..." : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
