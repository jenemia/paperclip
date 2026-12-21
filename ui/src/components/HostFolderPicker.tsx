import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUp, Folder, FolderGit2, Home } from "lucide-react";
import { projectsApi } from "../api/projects";
import { describeError } from "../api/errors";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { Button } from "./ui/button";

/**
 * Pick a folder on the execution host. A browser cannot give a page the absolute
 * path of a folder it picked, and the browser may run on another device than
 * Paperclip, so this browses the host's folders through the server.
 */
export function HostFolderPickerDialog({ companyId, initialPath, onSelect, onClose }: {
  companyId: string;
  initialPath?: string;
  onSelect: (path: string) => void;
  onClose: () => void;
}) {
  const [current, setCurrent] = useState<string | undefined>(initialPath?.trim() || undefined);
  const [typed, setTyped] = useState(initialPath?.trim() ?? "");
  const listing = useQuery({
    queryKey: ["host-folders", companyId, current ?? ""],
    queryFn: () => projectsApi.hostFolders(companyId, current),
    retry: false,
  });
  const data = listing.data;
  // Show where the listing actually is (home when no path was given, or a resolved path).
  useEffect(() => { if (data?.path) setTyped(data.path); }, [data?.path]);
  const go = (path: string | undefined) => { setCurrent(path); setTyped(path ?? ""); };

  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="flex max-h-(--sz-calc-18) flex-col gap-3 sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Choose folder</DialogTitle>
        <DialogDescription>Folders on the computer where Paperclip runs.</DialogDescription>
      </DialogHeader>
      <form className="flex items-center gap-1" onSubmit={(event) => { event.preventDefault(); go(typed.trim() || undefined); }}>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Parent folder" disabled={!data?.parent} onClick={() => data?.parent && go(data.parent)}><ArrowUp className="size-4" /></Button>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Home folder" onClick={() => go(undefined)}><Home className="size-4" /></Button>
        <input aria-label="Folder path" value={typed} onChange={(event) => setTyped(event.target.value)} spellCheck={false} autoComplete="off"
          className="h-8 min-w-0 flex-1 rounded-md border border-input bg-transparent px-2 font-mono text-xs outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring" />
      </form>
      <div role="listbox" aria-label="Folders" className="min-h-48 flex-1 overflow-y-auto rounded-md border border-border">
        {listing.isPending && <p role="status" className="p-3 text-sm text-muted-foreground">Loading folders…</p>}
        {listing.isError && <p role="alert" className="p-3 text-sm text-destructive">{describeError(listing.error).body}</p>}
        {data && data.entries.length === 0 && <p className="p-3 text-sm text-muted-foreground">No folders here.</p>}
        {data?.entries.map((entry) => (
          <button key={entry.path} type="button" role="option" aria-selected={false} onClick={() => go(entry.path)}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-accent/50">
            {entry.isGitRepo ? <FolderGit2 className="size-4 shrink-0 text-muted-foreground" /> : <Folder className="size-4 shrink-0 text-muted-foreground" />}
            <span className="truncate" data-no-translate>{entry.name}</span>
          </button>
        ))}
        {data?.truncated && <p className="p-3 text-xs text-muted-foreground">Only the first 1000 folders are shown.</p>}
      </div>
      <DialogFooter className="items-center gap-2 sm:justify-between">
        <span className="min-w-0 truncate font-mono text-xs text-muted-foreground" data-no-translate>{data?.path}</span>
        <div className="flex shrink-0 gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="button" disabled={!data} onClick={() => { if (data) { onSelect(data.path); onClose(); } }}>Select this folder</Button>
        </div>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

export function HostFolderPickerButton({ companyId, value, onSelect, disabled, size = "sm" }: {
  companyId: string;
  size?: "sm" | "xs";
  value?: string;
  onSelect: (path: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return <>
    <Button type="button" variant="outline" size={size} className={size === "xs" ? "h-6 shrink-0 px-2" : "shrink-0"} disabled={disabled} onClick={() => setOpen(true)}>Browse…</Button>
    {open && <HostFolderPickerDialog companyId={companyId} initialPath={value} onSelect={onSelect} onClose={() => setOpen(false)} />}
  </>;
}
