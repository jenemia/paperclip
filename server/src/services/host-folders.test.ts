import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { listHostFolders } from "./host-folders.js";

let root: string;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "host-folders-")));
  fs.mkdirSync(path.join(root, "beta"));
  fs.mkdirSync(path.join(root, "alpha", ".git"), { recursive: true });
  fs.mkdirSync(path.join(root, ".hidden"));
  fs.writeFileSync(path.join(root, "file.txt"), "x");
  fs.symlinkSync(path.join(root, "beta"), path.join(root, "linked"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

it("lists only visible folders, sorted, with git repos marked", async () => {
  const listing = await listHostFolders(root, { home: root });
  expect(listing.path).toBe(root);
  expect(listing.parent).toBe(path.dirname(root));
  expect(listing.entries.map((entry) => [entry.name, entry.isGitRepo])).toEqual([["alpha", true], ["beta", false], ["linked", false]]);
});

it("shows hidden folders on request and defaults to home", async () => {
  expect((await listHostFolders(undefined, { home: root, showHidden: true })).entries.map((entry) => entry.name)).toContain(".hidden");
  expect((await listHostFolders("~/alpha", { home: root })).isGitRepo).toBe(true);
});

it("rejects relative and missing paths", async () => {
  await expect(listHostFolders("relative/path", { home: root })).rejects.toMatchObject({ status: 400 });
  await expect(listHostFolders(path.join(root, "missing"), { home: root })).rejects.toMatchObject({ status: 404 });
  await expect(listHostFolders(path.join(root, "file.txt"), { home: root })).rejects.toMatchObject({ status: 404 });
});
