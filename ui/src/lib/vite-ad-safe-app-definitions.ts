import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

/**
 * Serve `packages/shared/src/app-definitions/*.json` under opaque module ids in
 * the Vite dev server.
 *
 * The dev server loads every module by its own file name. Ad and tracker
 * blockers match request URLs such as `.../plausible.json` or `.../sentry.json`
 * and cancel them (`ERR_BLOCKED_BY_CLIENT`). One cancelled import fails the whole
 * module graph, so the app never mounts and shows "Paperclip couldn't start".
 * The production build is not affected because it bundles these files into
 * hashed chunks; this plugin only applies to `vite serve`.
 */

const APP_DEFINITION_FILE = /[\\/]app-definitions[\\/]([^\\/]+\.json)$/;
const VIRTUAL_PREFIX = "\0paperclip-appdef:";

export function adSafeAppDefinitionKey(filePath: string): string {
  return createHash("sha1").update(path.basename(filePath)).digest("hex").slice(0, 12);
}

export function adSafeAppDefinitions(): Plugin {
  const files = new Map<string, string>();
  return {
    name: "paperclip-ad-safe-app-definitions",
    apply: "serve",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (!APP_DEFINITION_FILE.test(source.split("?")[0]!)) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      if (!resolved || resolved.external) return null;
      const filePath = resolved.id.split("?")[0]!;
      if (!APP_DEFINITION_FILE.test(filePath)) return null;
      const key = adSafeAppDefinitionKey(filePath);
      files.set(key, filePath);
      return VIRTUAL_PREFIX + key;
    },
    load(id) {
      if (!id.startsWith(VIRTUAL_PREFIX)) return null;
      const filePath = files.get(id.slice(VIRTUAL_PREFIX.length));
      if (!filePath) return null;
      this.addWatchFile(filePath);
      const json = JSON.parse(fs.readFileSync(filePath, "utf8"));
      return `export default ${JSON.stringify(json)};`;
    },
  };
}
