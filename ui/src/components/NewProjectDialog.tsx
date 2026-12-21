import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PROJECT_COLORS, type Project, type ProjectRepository } from "@paperclipai/shared";
import { X } from "lucide-react";
import { useDialog } from "../context/DialogContext";
import { useCompany } from "../context/CompanyContext";
import { projectsApi } from "../api/projects";
import { instanceSettingsApi } from "../api/instanceSettings";
import { describeError } from "../api/errors";
import { queryKeys } from "../lib/queryKeys";
import { trackRecentProject } from "../lib/recent-projects";
import { ProjectTile } from "./ProjectTile";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { QueryErrorState, useQueryView } from "./QueryView";
import { NativeSelect } from "./ui/select";
import { Button } from "./ui/button";
import { ProjectRepositoryInput, repositoryOptionsKey } from "./ProjectRepositoryInput";
import { ProjectGitConnectionChoice } from "./ProjectGitConnectionChoice";
import { HostFolderPickerButton } from "./HostFolderPicker";
import { ConnectionSetupFlow } from "@/features/connections/ConnectionSetupFlow";

export function NewProjectDialog() {
  const { newProjectOpen, closeNewProject } = useDialog();
  const { selectedCompanyId } = useCompany();
  return selectedCompanyId && newProjectOpen
    ? <NewProjectForm key={selectedCompanyId} companyId={selectedCompanyId} onClose={closeNewProject} /> : null;
}

/** `onCreated` runs with the new project before the form closes (a caller filing it somewhere, say). */
export function NewProjectForm({ companyId, onClose, onCreated }: { companyId: string; onClose: () => void; onCreated?: (project: Project) => Promise<unknown> | void }) {
  const client = useQueryClient();
  const [name, setName] = useState("");
  const [color] = useState(() => PROJECT_COLORS[Math.floor(Math.random() * PROJECT_COLORS.length)]!);
  const [repos, setRepos] = useState<ProjectRepository[]>([]);
  const [gitGrantId, setGitGrantId] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [localFolder, setLocalFolder] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState<string | null>(null);
  const environments = useQuery({ queryKey: queryKeys.projects.environments(companyId), queryFn: () => projectsApi.environmentOptions(companyId), gcTime: 0 });
  const environmentView = useQueryView(environments);
  const options = environmentView.data;
  const groupOf = (id: string | null | undefined) => options?.groups.find(group => group.environments.some(environment => environment.id === id));
  const onlyGroupRemains = options?.groups.length === 1 && Boolean(selectedEnvironmentId) && !groupOf(selectedEnvironmentId);
  const environmentId = onlyGroupRemains ? options?.defaultEnvironmentId : selectedEnvironmentId ?? options?.defaultEnvironmentId;
  const selectedGroup = groupOf(environmentId);
  const environmentReady = Boolean(environmentView.kind !== "error" && options && (!options.error || selectedGroup) && (!options.groups.length || selectedGroup));

  // A local folder is an absolute path on the execution host. Fail closed while the
  // policy is unknown, and hide it under the managed-sandbox-only policy.
  const { data: experimentalSettings } = useQuery({ queryKey: queryKeys.instance.experimentalSettings, queryFn: () => instanceSettingsApi.getExperimental() });
  const hideHostPaths = experimentalSettings === undefined || experimentalSettings.enableManagedSandboxOnly === true;
  const cwd = hideHostPaths ? "" : localFolder.trim();
  const cwdError = cwd && !(cwd.startsWith("/") || /^[A-Za-z]:[\\/]/.test(cwd)) ? "Local folder must be a full absolute path." : null;

  const needsGitConsent = selectedGroup?.requiresGitAuthorization === true && repos.some(repo => repo.private);
  const ready = environmentReady && (!needsGitConsent || Boolean(gitGrantId)) && !cwdError;
  const create = useMutation({
    mutationFn: () => projectsApi.create(companyId, { name: name.trim(), color, status: "planned", ...(cwd ? { workspace: { sourceType: "local_path", cwd, isPrimary: true } } : { repositoryIds: repos.map((repo) => repo.id) }), ...(needsGitConsent ? { gitAuthorizationGrantId: gitGrantId } : {}), ...(selectedGroup ? { environmentId, expectedStorageProviderPluginId: selectedGroup.storageProviderPluginId } : {}) }),
    onSuccess: async (project) => {
      trackRecentProject(project.id, companyId);
      void client.invalidateQueries({ queryKey: queryKeys.projects.all(companyId) });
      await onCreated?.(project);
      onClose();
    },
  });
  return <Dialog open onOpenChange={(open) => { if (!open && !create.isPending) onClose(); }}>
    <DialogContent showCloseButton={false} aria-describedby={undefined}
      className="flex max-h-(--sz-calc-18) flex-col gap-0 overflow-hidden p-0 shadow-sm sm:max-w-lg"
      onOpenAutoFocus={(event) => { event.preventDefault(); input.current?.focus(); }}>
      {connecting ? <div className="min-h-0 overflow-y-auto p-5">
        <DialogTitle className="sr-only">Connect GitHub</DialogTitle>
        <ConnectionSetupFlow host="dialog" serviceSlug="github" forceNewConnection onCancel={() => setConnecting(false)} onComplete={() => {
          void client.invalidateQueries({ queryKey: repositoryOptionsKey(companyId) });
          void client.invalidateQueries({ queryKey: ["project-git-authorization-options", companyId] });
          setConnecting(false);
        }} />
      </div> : <form className="flex min-h-0 flex-col overflow-hidden" onSubmit={(event) => { event.preventDefault(); if (name.trim() && ready && !create.isPending) create.mutate(); }}>
        <div className="flex shrink-0 flex-col gap-4 px-5 pb-4 pt-5">
          <div className="flex items-center justify-between gap-3">
            <DialogTitle className="text-lg font-semibold">Create project</DialogTitle>
            <Button type="button" variant="ghost" size="icon-sm" disabled={create.isPending} aria-label="Close new project" onClick={onClose}><X className="size-4" /></Button>
          </div>
          <div className="flex items-center gap-3 rounded-lg border border-input px-3 focus-within:border-ring focus-within:ring-1 focus-within:ring-ring">
            <ProjectTile color={color} size="sm" />
            <input ref={input} aria-label="Project name" value={name} disabled={create.isPending} onChange={(event) => setName(event.target.value)} placeholder="Project name" required
              className="h-10 w-full min-w-0 border-0 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm" />
          </div>
        </div>
        <div role="region" aria-label="Source repositories" tabIndex={0} className="min-h-0 overflow-y-auto overscroll-contain px-5 pb-1 outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring">
          {options && options.groups.length > 1 && <div className="mb-4 space-y-2">
            <label htmlFor="project-environment" className="text-sm font-medium">Available in</label>
            <NativeSelect id="project-environment" value={selectedGroup?.environments[0].id ?? ""} disabled={create.isPending}
              onChange={event => setSelectedEnvironmentId(event.target.value)}>
              {!selectedGroup && <option value="" disabled>Select environments</option>}
              {options.groups.map(group => <option key={group.environments[0].id} value={group.environments[0].id}>
                {group.environments.map(environment => environment.name).join(", ")}
              </option>)}
            </NativeSelect>
            <p className="text-xs text-muted-foreground">These environments can share this project's working files. The storage choice stays with the project.</p>
          </div>}
          {(environmentView.kind === "loading" || environmentView.kind === "reconnecting") && <p role="status" className="mb-3 text-sm text-muted-foreground">Loading environments…</p>}
          {environmentView.kind === "error" && <QueryErrorState error={environmentView.error} size="inline" action="load project environments"
            className="mb-3" onRetry={environmentView.retry} retrying={environmentView.isFetching} />}
          {options?.error && !selectedGroup && <p role="alert" className="mb-3 text-sm text-destructive">{options.error}</p>}
          <ProjectRepositoryInput companyId={companyId} selected={repos} onChange={repos => { setRepos(repos); setGitGrantId(""); }} onConnect={() => setConnecting(true)} disabled={create.isPending || Boolean(cwd)} />
          {!hideHostPaths && <div className="mt-4 space-y-2 pb-3">
            <label htmlFor="project-local-folder" className="text-sm font-medium">Local folder</label>
            <div className="flex items-center gap-2">
            <input id="project-local-folder" value={localFolder} disabled={create.isPending || repos.length > 0} onChange={event => setLocalFolder(event.target.value)}
              placeholder="/absolute/path/to/project" spellCheck={false} autoComplete="off"
              className="h-9 min-w-0 flex-1 rounded-md border border-input bg-transparent px-3 font-mono text-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50" />
              <HostFolderPickerButton companyId={companyId} value={localFolder} onSelect={setLocalFolder} disabled={create.isPending || repos.length > 0} />
            </div>
            {cwdError ? <p role="alert" className="text-xs text-destructive">{cwdError}</p>
              : <p className="text-xs text-muted-foreground">{repos.length > 0 ? "Remove the selected repositories to use a local folder instead." : "Use an existing folder on this machine instead of a repository. Agents work in this folder by default."}</p>}
          </div>}
          {needsGitConsent && <div className="py-4"><ProjectGitConnectionChoice companyId={companyId} value={gitGrantId} onChange={setGitGrantId} onConnect={() => setConnecting(true)}
            repositoryIds={repos.filter(repo => repo.private).map(repo => repo.id)} disabled={create.isPending} /></div>}
        </div>
        {create.status === "error" && <p role="alert" className="px-5 pt-3 text-sm text-destructive">{describeError(create.error).body}</p>}
        <div className="flex shrink-0 justify-between gap-2 px-5 py-5">
          <Button type="button" variant="ghost" disabled={create.isPending} onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={!name.trim() || !ready || create.isPending}>{create.isPending ? "Creating…" : "Create project"}</Button>
        </div>
      </form>}
    </DialogContent>
  </Dialog>;
}
