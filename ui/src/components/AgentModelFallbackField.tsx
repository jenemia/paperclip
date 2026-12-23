import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AGENT_MODEL_FALLBACK_ADAPTER_TYPES, type AgentModelFallback } from "@paperclipai/shared";
import { agentsApi, type AdapterModel } from "../api/agents";
import { setupEfforts } from "../lib/agent-setup-fields";
import { queryKeys } from "../lib/queryKeys";
import { getAdapterLabel } from "../adapters/adapter-display-registry";
import { Field } from "./agent-config-primitives";
import { ModelDropdown } from "./AgentConfigForm";
import { SelectPopover } from "@/components/ui/select";

/** The second-choice model an agent uses while its own model is out of quota. */
export function AgentModelFallbackField({ companyId, adapterType, primaryModels, value, onChange }: {
  companyId: string;
  /** The agent's own adapter; a fallback on the same one keeps its account and settings. */
  adapterType: string;
  primaryModels: AdapterModel[];
  value: AgentModelFallback | null;
  onChange: (value: AgentModelFallback | undefined) => void;
}) {
  const [modelOpen, setModelOpen] = useState(false);
  // A harness without a model is not a usable fallback, so it is saved only once a model is chosen.
  const [pendingAdapter, setPendingAdapter] = useState<AgentModelFallback["adapterType"] | null>(null);
  const selectedAdapter = pendingAdapter ?? value?.adapterType ?? null;
  const otherAdapter = selectedAdapter && selectedAdapter !== "same" ? selectedAdapter : null;
  const harness = selectedAdapter === "same" ? adapterType : selectedAdapter;
  // The server hands an effort only to these harnesses.
  const effortsFor = (model: string) => harness === "claude_local" || harness === "codex_local" ? setupEfforts(harness, model) : [];
  const efforts = value && !pendingAdapter ? effortsFor(value.model) : [];
  const models = useQuery({
    queryKey: queryKeys.agents.adapterModels(companyId, otherAdapter ?? ""),
    queryFn: () => agentsApi.adapterModels(companyId, otherAdapter!),
    enabled: Boolean(otherAdapter),
  });

  return (
    <div className="space-y-3" data-testid="agent-model-fallback">
      <Field label="Fallback harness" hint="When this agent's model runs out of quota, its work continues on the fallback model until the quota resets. Another harness uses this computer's own sign-in.">
        <SelectPopover
          aria-label="Fallback harness"
          value={selectedAdapter ?? ""}
          onValueChange={next => {
            if (!next) {
              setPendingAdapter(null);
              if (value) onChange(undefined);
            } else {
              setPendingAdapter(next === value?.adapterType ? null : next as AgentModelFallback["adapterType"]);
            }
          }}
          options={[
            { value: "", label: "No fallback" },
            { value: "same", label: "Same harness, different model" },
            ...AGENT_MODEL_FALLBACK_ADAPTER_TYPES.filter(type => type !== adapterType)
              .map(type => ({ value: type, label: getAdapterLabel(type) })),
          ]}
        />
      </Field>
      {selectedAdapter && (
        <>
          <ModelDropdown
            label="Fallback model"
            models={otherAdapter ? models.data ?? [] : primaryModels}
            loadingModels={Boolean(otherAdapter) && models.isLoading}
            value={pendingAdapter ? "" : value?.model ?? ""}
            onChange={model => {
              if (!model) return;
              const effort = pendingAdapter ? undefined : value?.effort;
              onChange({ adapterType: selectedAdapter, model, ...(effort && effortsFor(model).includes(effort) ? { effort } : {}) });
              setPendingAdapter(null);
            }}
            open={modelOpen}
            onOpenChange={setModelOpen}
            allowDefault={false}
            required
            groupByProvider={false}
            preserveOrder
            creatable
          />
          {value && efforts.length > 0 && (
            <Field label="Fallback thinking effort">
              <SelectPopover
                aria-label="Fallback thinking effort"
                value={value.effort ?? ""}
                onValueChange={next => {
                  const { effort: _previous, ...rest } = value;
                  onChange(next ? { ...rest, effort: next as AgentModelFallback["effort"] } : rest);
                }}
                options={[
                  { value: "", label: "Auto" },
                  ...efforts.map(id => ({ value: id, label: id === "xhigh" ? "X-High" : id[0]!.toUpperCase() + id.slice(1) })),
                ]}
              />
            </Field>
          )}
          {pendingAdapter && <p className="text-xs text-muted-foreground">Choose a fallback model to finish this setting.</p>}
        </>
      )}
    </div>
  );
}
