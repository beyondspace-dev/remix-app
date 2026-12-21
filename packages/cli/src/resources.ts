import fs from "node:fs/promises";
import path from "node:path";

import type { InlineConfig, Logger, UserConfig } from "vite";

import { fail } from "./errors.js";

const RESOURCES_DIR = "resources";
const PACKAGED_PREFIX = "__remix_resources__/";
const RESOURCE_URL =
  /^(?:\$resources\/|\/resources\/|\.{1,2}\/(?:.*\/)?resources\/)/;
const CSS_IMPORTER = /\.(?:css|less|sass|scss|styl|stylus|pcss|postcss|sss)(?:$|\?)/;

/** Lists the files under `resources/` with `/` separators, in stable order. */
export async function listResources(cwd: string): Promise<string[]> {
  const root = path.join(cwd, RESOURCES_DIR);
  const entries = await fs
    .readdir(root, { recursive: true, withFileTypes: true })
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") return [];
      throw error;
    });
  return entries
    .filter((entry) => entry.isFile() && !entry.name.startsWith("."))
    .map((entry) => toPosix(path.relative(root, path.join(entry.parentPath, entry.name))))
    .sort();
}

/**
 * Lets CSS refer to files under `resources/` with `$resources/` or a path.
 * Built CSS uses the packaged file itself, without inlining or copying it.
 * The URL equals `context.resources.url()`, so preloaded images are reused.
 */
export function resourceUrlConfig(
  cwd: string,
  command: "build" | "serve",
  user: UserConfig,
): InlineConfig {
  const root = path.join(cwd, RESOURCES_DIR);
  const renderUserUrl = user.experimental?.renderBuiltUrl;
  let logger: Logger | undefined;

  async function resolve(
    source: string,
    importer: string | undefined,
  ): Promise<string | null> {
    if (!importer || !CSS_IMPORTER.test(importer)) return null;
    const [, url, suffix] = /^([^?#]*)(.*)$/s.exec(source)!;
    const importerFile = importer.replace(/\?.*$/s, "");
    const file = url.startsWith("$")
      ? path.join(cwd, url.slice(1))
      : url.startsWith("/")
        ? path.join(cwd, url)
        : path.resolve(path.dirname(importerFile), url);
    const name = toPosix(path.relative(root, file));
    if (name.startsWith("../") || path.isAbsolute(name)) return null;

    if (!(await listResources(cwd)).includes(name)) {
      const message = `CSS refers to a missing resource: resources/${name} (${toPosix(path.relative(cwd, importerFile))})`;
      if (command === "build") fail(message);
      logger?.error(message);
    }
    const query = command === "build" ? "?no-inline" : "";
    return toPosix(file) + query + (/#.*$/s.exec(suffix)?.[0] ?? "");
  }

  function assetsInlineLimit(file: string, content: Buffer) {
    if (toPosix(file).startsWith(`${toPosix(root)}/`)) return false;
    const limit = user.build?.assetsInlineLimit;
    if (typeof limit === "function") return limit(file, content);
    return limit === undefined ? undefined : content.length < Number(limit);
  }

  return {
    plugins: [
      {
        name: "remix:resources",
        enforce: "post",
        configResolved(config) {
          logger = config.logger;
        },
        generateBundle(_options, bundle) {
          for (const name of Object.keys(bundle)) {
            if (name.startsWith(PACKAGED_PREFIX)) delete bundle[name];
          }
        },
      },
    ],
    resolve: {
      alias: [
        { find: RESOURCE_URL, replacement: "$&", customResolver: resolve },
      ],
    },
    ...(command === "serve" ? { build: { assetsInlineLimit } } : {}),
    experimental: {
      renderBuiltUrl(filename, context) {
        if (!filename.startsWith(PACKAGED_PREFIX)) {
          return renderUserUrl?.(filename, context);
        }
        const url = `../${RESOURCES_DIR}/${filename.slice(PACKAGED_PREFIX.length)}`;
        return context.hostType === "js"
          ? {
              runtime: `new URL(${JSON.stringify(encodeURI(url))}, import.meta.url).href`,
            }
          : url;
      },
    },
  };
}

/** Marks assets that come from `resources/`, which the package has already. */
export function assetFileName(asset: { originalFileNames: string[] }): string {
  const resource = asset.originalFileNames.find((name) =>
    name.startsWith(`${RESOURCES_DIR}/`),
  );
  return resource
    ? PACKAGED_PREFIX + resource.slice(RESOURCES_DIR.length + 1)
    : "[name]-[hash][extname]";
}

function toPosix(file: string): string {
  return file.replaceAll("\\", "/");
}
