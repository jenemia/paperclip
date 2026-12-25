import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Pencil, X } from "lucide-react";
import type { Agent } from "@paperclipai/shared";
import { agentsApi } from "@/api/agents";
import { describeError } from "@/api/errors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AGENT_CONCURRENCY_MAX,
  AGENT_CONCURRENCY_MIN,
  agentConcurrencyLimit,
  parseConcurrencyInput,
} from "@/lib/agent-concurrency";
import { queryKeys } from "@/lib/queryKeys";

/** Roster cell that shows how many runs an agent may execute at once, and edits it in place. */
export function AgentConcurrencyCell({ companyId, agent }: { companyId: string; agent: Agent }) {
  const client = useQueryClient();
  const [draft, setDraft] = useState<string | null>(null);
  const limit = agentConcurrencyLimit(agent);
  const save = useMutation({
    mutationFn: async (maxConcurrentRuns: number) => {
      // PATCH replaces runtimeConfig, and the roster copy may be stale, so merge into
      // a fresh read. The revision makes the server reject a concurrent edit and
      // restore any redacted values.
      const current = await agentsApi.getConfiguration(agent.id, companyId);
      const heartbeat = current.runtimeConfig?.heartbeat as Record<string, unknown> | undefined;
      return agentsApi.update(agent.id, {
        runtimeConfig: { ...current.runtimeConfig, heartbeat: { ...heartbeat, maxConcurrentRuns } },
        expectedConfigurationRevision: current.configurationRevision,
      }, companyId);
    },
    onSuccess: async (updated) => {
      client.setQueryData<Agent[]>(queryKeys.agents.list(companyId), (list) =>
        list?.map((item) => (item.id === updated.id ? { ...item, runtimeConfig: updated.runtimeConfig } : item)));
      setDraft(null);
      await client.invalidateQueries({ queryKey: queryKeys.agents.list(companyId) });
      await client.invalidateQueries({ queryKey: queryKeys.agents.detail(agent.id) });
    },
  });

  if (limit.kind === "unknown") return <span className="text-muted-foreground">—</span>;
  if (limit.kind === "fixed") {
    return <span className="text-muted-foreground" title="This runner runs one task at a time">{limit.value}</span>;
  }

  const close = () => {
    setDraft(null);
    save.reset();
  };

  if (draft === null) {
    return (
      <Button
        type="button"
        size="xs"
        variant="ghost"
        aria-label={`Edit concurrent runs for ${agent.name}`}
        onClick={() => setDraft(String(limit.value))}
      >
        <span data-testid="agent-concurrency-value">{limit.value}</span>
        <Pencil className="size-3 text-muted-foreground" aria-hidden />
      </Button>
    );
  }

  const parsed = parseConcurrencyInput(draft);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (parsed === null || save.isPending) return;
    if (parsed === limit.value) close();
    else save.mutate(parsed);
  };

  return (
    <form className="space-y-1" onSubmit={submit} noValidate>
      <div className="flex items-center gap-1">
        <Input
          type="number"
          inputMode="numeric"
          autoFocus
          min={AGENT_CONCURRENCY_MIN}
          max={AGENT_CONCURRENCY_MAX}
          step={1}
          className="h-7 w-16"
          aria-label={`Concurrent runs for ${agent.name}`}
          aria-invalid={parsed === null}
          value={draft}
          disabled={save.isPending}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !save.isPending) close();
          }}
        />
        <Button type="submit" size="icon-xs" variant="ghost" aria-label="Save" disabled={parsed === null || save.isPending}>
          <Check className="size-3.5" aria-hidden />
        </Button>
        <Button type="button" size="icon-xs" variant="ghost" aria-label="Cancel" disabled={save.isPending} onClick={close}>
          <X className="size-3.5" aria-hidden />
        </Button>
      </div>
      {parsed === null && <p className="text-destructive">Enter a whole number from 1 to 50</p>}
      {save.isError && <p role="alert" className="max-w-48 whitespace-normal text-destructive">{describeError(save.error).body}</p>}
    </form>
  );
}
