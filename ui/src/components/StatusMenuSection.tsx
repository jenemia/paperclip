import { useState } from "react";
import { ChevronDown, ChevronRight, CircleDot } from "lucide-react";
import type { TaskStatusPresentationInput } from "../lib/task-status-presentation";
import { StatusOptionList } from "./StatusIcon";

/** "Change status" row for a task actions menu; expands the choices inside the same menu. */
export function StatusMenuSection({ onSelect, ...presentation }: TaskStatusPresentationInput & { onSelect: (status: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const Chevron = expanded ? ChevronDown : ChevronRight;

  return (
    <>
      <button
        type="button"
        className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-accent/50"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
      >
        <CircleDot className="h-3 w-3" />
        Change status
        <Chevron className="ml-auto h-3 w-3" />
      </button>
      {expanded ? (
        <div className="pl-3">
          <StatusOptionList {...presentation} onSelect={onSelect} />
        </div>
      ) : null}
    </>
  );
}
