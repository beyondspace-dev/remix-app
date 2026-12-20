import fs from "node:fs/promises";
import path from "node:path";

import type { RemixConfig } from "@remixapp/sdk";
import {
  createServer,
  mergeConfig,
  normalizePath,
  type ConfigEnv,
  type InlineConfig,
  type UserConfigExport,
  type ViteDevServer,
} from "vite";

import { createProjectManifest } from "./build.js";
import { loadRemixConfig, resolveViteConfig } from "./config.js";
import { openDevBrowser, type DevBrowser } from "./dev-browser.js";
import { relativeImport } from "./paths.js";
import { resourceUrlConfig } from "./resources.js";
import { writeProjectTypes } from "./types.js";

export interface DevOptions {
  cwd: string;
  host?: string | boolean;
  port?: number;
  /** Opens a separate browser window with touch input. */
  open?: boolean;
}

const FRAME_PATH = "/project-frame.html";
const RESOURCES_EVENT = "remix:resources-changed";
const TYPES_DELAY_MS = 100;
const FRAME_HTML = `<!doctype html>
<html>
  <head>
    <meta charset="UTF-8" />
    <style>::-webkit-scrollbar { width: 0; height: 0; }</style>
  </head>
  <body></body>
</html>
`;

interface DevPaths {
  cwd: string;
  devDir: string;
  devEntry: string;
  projectEntry: string;
}

export async function devProject(options: DevOptions): Promise<ViteDevServer> {
  const cwd = path.resolve(options.cwd);
  const { config, configFile } = await loadRemixConfig(cwd, {
    command: "serve",
    mode: "development",
  });
  const updateTypes = () => writeProjectTypes(cwd, config, configFile);
  await updateTypes();

  const entryFile = path.resolve(cwd, config.entry);
  const styleFiles = (config.styles ?? []).map((style) =>
    path.resolve(cwd, style),
  );

  await assertFile(
    entryFile,
    `Configured entry does not exist: ${config.entry}`,
  );

  for (const [index, styleFile] of styleFiles.entries()) {
    await assertFile(
      styleFile,
      `Configured style does not exist at styles[${index}]: ${config.styles?.[index]}`,
    );
  }

  const paths = getDevPaths(cwd);
  await fs.mkdir(paths.devDir, { recursive: true });
  await Promise.all([
    fs.writeFile(paths.devEntry, createDevEntry(paths, config), "utf8"),
    fs.writeFile(
      paths.projectEntry,
      createProjectEntry(paths, entryFile, styleFiles),
      "utf8",
    ),
  ]);

  const server = await createDevServer(paths, config.vite, options);
  installIndexMiddleware(server, paths);
  watchResources(server, paths, updateTypes);

  await server.listen();
  server.printUrls();
  printDevHints(server);
  bindShutdown(
    server,
    options.open ? await openServer(server, cwd) : undefined,
  );
  return server;
}

async function openServer(
  server: ViteDevServer,
  cwd: string,
): Promise<DevBrowser | undefined> {
  const url = server.resolvedUrls?.local[0];
  const browser = url && (await openDevBrowser(url, cwd));
  if (browser) return browser;

  console.log("Chrome or Edge was not found, so touch input is not available.");
  server.openBrowser();
  return undefined;
}

function getDevPaths(cwd: string): DevPaths {
  const devDir = path.join(cwd, ".remix", "dev");

  return {
    cwd,
    devDir,
    devEntry: path.join(devDir, "main.ts"),
    projectEntry: path.join(devDir, "project.ts"),
  };
}

async function createDevServer(
  paths: DevPaths,
  userViteConfig: UserConfigExport | undefined,
  options: DevOptions,
): Promise<ViteDevServer> {
  const env: ConfigEnv = {
    command: "serve",
    mode: "development",
  };
  const resolvedUserConfig = await resolveViteConfig(userViteConfig, env);
  const serverOptions: InlineConfig["server"] = {};

  if (options.host !== undefined) {
    serverOptions.host = options.host;
  }

  if (options.port !== undefined) {
    serverOptions.port = options.port;
  }

  if (options.open !== undefined) {
    serverOptions.open = false;
  }

  const requiredConfig: InlineConfig = {
    configFile: false,
    root: paths.cwd,
    base: "./",
    publicDir: false,
    appType: "custom",
    server: serverOptions,
  };

  return await createServer(
    mergeConfig(
      mergeConfig(resolvedUserConfig, requiredConfig),
      resourceUrlConfig(paths.cwd, "serve", resolvedUserConfig),
    ),
  );
}

function installIndexMiddleware(server: ViteDevServer, paths: DevPaths): void {
  server.middlewares.use(async (request, response, next) => {
    const source = request.url && getDevDocument(request.url, paths);
    if (!request.url || !source) {
      next();
      return;
    }

    try {
      const html = await server.transformIndexHtml(request.url, source);
      response.statusCode = 200;
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end(html);
    } catch (error) {
      next(error);
    }
  });
}

function watchResources(
  server: ViteDevServer,
  paths: DevPaths,
  updateTypes: () => Promise<unknown>,
): void {
  const resources = path.join(paths.cwd, "resources") + path.sep;
  let typesTimer: ReturnType<typeof setTimeout> | undefined;
  server.watcher.on("all", (event, file) => {
    if (!path.resolve(file).startsWith(resources)) return;
    server.ws.send({ type: "custom", event: RESOURCES_EVENT });
    if (event !== "add" && event !== "unlink") return;
    clearTimeout(typesTimer);
    typesTimer = setTimeout(() => {
      updateTypes().catch((error: unknown) => {
        server.config.logger.error(`Failed to update project types: ${error}`);
      });
    }, TYPES_DELAY_MS);
  });
}

function getDevDocument(url: string, paths: DevPaths): string | undefined {
  const { pathname } = new URL(url, "http://remix.local");
  if (pathname === "/" || pathname === "/index.html") {
    return createDevHtml(paths);
  }
  return pathname === FRAME_PATH ? FRAME_HTML : undefined;
}

function createDevHtml(paths: DevPaths): string {
  const entryUrl = `/@fs/${normalizePath(paths.devEntry)}`;

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>remixApp Dev Host</title>
  </head>
  <body>
    <script type="module" src="${entryUrl}"></script>
  </body>
</html>
`;
}

function createDevEntry(paths: DevPaths, config: RemixConfig): string {
  const manifest = createProjectManifest(config);

  return `import { startRemixDevHost } from "@remixapp/cli/dev-runtime";
import type { RemixProjectManifest } from "@remixapp/sdk";

const manifest = ${JSON.stringify(manifest, null, 2)} satisfies RemixProjectManifest;
const devHost = startRemixDevHost({
  manifest,
  frameUrl: ${JSON.stringify(FRAME_PATH)},
  moduleUrl: ${JSON.stringify(`/@fs/${normalizePath(paths.projectEntry)}`)},
});

if (import.meta.hot) {
  import.meta.hot.on("vite:afterUpdate", () => {
    devHost.recoverProject();
  });

  import.meta.hot.on(${JSON.stringify(RESOURCES_EVENT)}, () => {
    devHost.refreshResources();
  });

  import.meta.hot.dispose(() => {
    void devHost.dispose();
  });
}
`;
}

function createProjectEntry(
  paths: DevPaths,
  entryFile: string,
  styleFiles: string[],
): string {
  const styleImports = styleFiles.map(
    (styleFile) =>
      `import ${JSON.stringify(relativeImport(paths.projectEntry, styleFile))};\n`,
  );
  const entryImport = JSON.stringify(
    relativeImport(paths.projectEntry, entryFile),
  );

  return `${styleImports.join("")}export * from ${entryImport};

if (import.meta.hot) {
  import.meta.hot.accept(${entryImport}, () => {
    window.parent.postMessage("remix:project-updated", window.location.origin);
  });
}
`;
}

async function assertFile(filePath: string, message: string): Promise<void> {
  try {
    const stat = await fs.stat(filePath);

    if (!stat.isFile()) {
      throw new Error(message);
    }
  } catch {
    throw new Error(message);
  }
}

function printDevHints(server: ViteDevServer): void {
  const urls = server.resolvedUrls?.local ?? [];

  if (urls.length > 0) {
    console.log(`remixApp dev host ready: ${urls[0]}`);
  } else {
    console.log("remixApp dev host ready");
  }

  console.log("Keyboard: Esc/Backspace=BACK, +/-=VOLUME_UP/DOWN");
}

function bindShutdown(server: ViteDevServer, browser?: DevBrowser): void {
  let closing = false;
  const close = async (): Promise<void> => {
    if (closing) {
      return;
    }

    closing = true;
    await Promise.all([browser?.close(), server.close()]);
  };

  process.once("SIGINT", () => {
    void close().finally(() => {
      process.exit(0);
    });
  });

  process.once("SIGTERM", () => {
    void close().finally(() => {
      process.exit(0);
    });
  });
}
