import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { badRequest, conflict, forbidden, notFound } from "../errors.js";

/**
 * Folder listing on the execution host, for choosing a project's local folder
 * from any browser. A browser cannot hand a page the absolute path of a folder
 * it picked, and the browser is often on another device than the host, so the
 * board browses the host's folders, and adds new ones, through the server instead.
 */

export interface HostFolderEntry {
  name: string;
  path: string;
  isGitRepo: boolean;
}

export interface HostFolderListing {
  path: string;
  parent: string | null;
  home: string;
  isGitRepo: boolean;
  entries: HostFolderEntry[];
  truncated: boolean;
}

const MAX_ENTRIES = 1000;

async function isDirectory(fullPath: string): Promise<boolean> {
  try {
    return (await fs.stat(fullPath)).isDirectory();
  } catch {
    return false;
  }
}

function resolveHostFolder(requestedPath: string | undefined, home: string): string {
  const raw = requestedPath?.trim() || home;
  const expanded = raw === "~" ? home : raw.startsWith("~/") ? path.join(home, raw.slice(2)) : raw;
  if (!path.isAbsolute(expanded)) throw badRequest("Folder path must be absolute");
  return path.resolve(expanded);
}

/** Create one folder directly inside an existing folder and return its path. */
export async function createHostFolder(
  parentPath: string,
  requestedName: string,
  opts: { home?: string } = {},
): Promise<{ path: string }> {
  const parent = resolveHostFolder(parentPath, opts.home ?? os.homedir());
  const name = requestedName.trim();
  // A single path segment only, so the new folder always lands inside the parent.
  if (!name || name === "." || name === ".." || /[/\\\0]/.test(name)) throw badRequest("Enter a valid folder name");
  const target = path.join(parent, name);
  try {
    await fs.mkdir(target);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EEXIST") throw conflict("A file or folder with this name already exists");
    if (code === "ENOENT" || code === "ENOTDIR") throw notFound("Folder not found");
    if (code === "EACCES" || code === "EPERM" || code === "EROFS") throw forbidden("Paperclip cannot create a folder here");
    if (code === "ENAMETOOLONG" || code === "EINVAL") throw badRequest("Enter a valid folder name");
    throw error;
  }
  return { path: target };
}

export async function listHostFolders(
  requestedPath: string | undefined,
  opts: { showHidden?: boolean; home?: string } = {},
): Promise<HostFolderListing> {
  const home = opts.home ?? os.homedir();
  const target = resolveHostFolder(requestedPath, home);

  let dirents;
  try {
    dirents = await fs.readdir(target, { withFileTypes: true });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") throw notFound("Folder not found");
    if (code === "EACCES" || code === "EPERM") throw forbidden("Paperclip cannot read this folder");
    throw error;
  }

  const entries: HostFolderEntry[] = [];
  for (const dirent of dirents) {
    if (!opts.showHidden && dirent.name.startsWith(".")) continue;
    const fullPath = path.join(target, dirent.name);
    const directory = dirent.isDirectory() || (dirent.isSymbolicLink() && (await isDirectory(fullPath)));
    if (!directory) continue;
    entries.push({ name: dirent.name, path: fullPath, isGitRepo: existsSync(path.join(fullPath, ".git")) });
  }
  entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }));

  const parent = path.dirname(target);
  return {
    path: target,
    parent: parent === target ? null : parent,
    home,
    isGitRepo: existsSync(path.join(target, ".git")),
    entries: entries.slice(0, MAX_ENTRIES),
    truncated: entries.length > MAX_ENTRIES,
  };
}
