import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import type { Readable, Writable } from "node:stream";

/** Read by the touch switch of the dev page. */
const TOUCH_BINDING = "__remixDevTouch";
const CLOSE_TIMEOUT_MS = 2000;

export interface DevBrowser {
  close(): Promise<void>;
}

interface DevToolsMessage {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  sessionId?: string;
}

/**
 * Opens the dev page in a separate Chromium window that reports mouse input as
 * touch input. The window is controlled through a pipe, so no debugging port
 * is opened.
 *
 * @returns `undefined` when no supported browser is installed.
 */
export async function openDevBrowser(
  url: string,
  cwd: string,
): Promise<DevBrowser | undefined> {
  const executable = findBrowser();
  if (!executable) return undefined;

  const profile = path.join(cwd, "node_modules", ".remix-dev-browser");
  await fs.mkdir(profile, { recursive: true });

  const browser = spawn(
    executable,
    [
      "--remote-debugging-pipe",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] },
  );
  const exited = new Promise<void>((resolve) => {
    browser.once("exit", () => resolve());
    browser.once("error", () => resolve());
  });
  const input = browser.stdio[3] as Writable;
  const output = browser.stdio[4] as Readable;
  input.on("error", () => undefined);
  output.on("error", () => undefined);

  let nextId = 0;
  const send = (
    method: string,
    params: Record<string, unknown> = {},
    sessionId?: string,
  ) => {
    nextId += 1;
    if (!input.writable) return nextId;
    input.write(
      `${JSON.stringify({ id: nextId, method, params, sessionId })}\0`,
    );
    return nextId;
  };
  const setTouch = (enabled: boolean, sessionId: string) => {
    send(
      "Emulation.setTouchEmulationEnabled",
      { enabled, maxTouchPoints: enabled ? 5 : 1 },
      sessionId,
    );
    send(
      "Emulation.setEmitTouchEventsForMouse",
      { enabled, configuration: enabled ? "mobile" : "desktop" },
      sessionId,
    );
  };

  let clearingCache: number | undefined;
  readMessages(output, ({ id, method, params, sessionId }) => {
    if (id !== undefined && id === clearingCache) {
      send("Page.navigate", { url }, sessionId);
    } else if (method === "Target.attachedToTarget") {
      const target = params as {
        sessionId: string;
        targetInfo: { type: string };
      };
      if (target.targetInfo.type === "page") {
        send("Runtime.enable", {}, target.sessionId);
        send("Runtime.addBinding", { name: TOUCH_BINDING }, target.sessionId);
        setTouch(true, target.sessionId);
        clearingCache ??= send(
          "Network.clearBrowserCache",
          {},
          target.sessionId,
        );
      }
      send("Runtime.runIfWaitingForDebugger", {}, target.sessionId);
    } else if (
      method === "Runtime.bindingCalled" &&
      params?.name === TOUCH_BINDING &&
      sessionId
    ) {
      setTouch(params.payload === "true", sessionId);
    }
  });
  send("Target.setAutoAttach", {
    autoAttach: true,
    waitForDebuggerOnStart: true,
    flatten: true,
  });

  return {
    async close() {
      send("Browser.close");
      const timer = setTimeout(() => browser.kill(), CLOSE_TIMEOUT_MS);
      await exited;
      clearTimeout(timer);
    },
  };
}

function readMessages(
  output: Readable,
  onMessage: (message: DevToolsMessage) => void,
): void {
  let pending = "";
  output.setEncoding("utf8");
  output.on("data", (chunk: string) => {
    const messages = (pending + chunk).split("\0");
    pending = messages.pop() ?? "";
    for (const message of messages) {
      onMessage(JSON.parse(message) as DevToolsMessage);
    }
  });
}

function findBrowser(): string | undefined {
  return browserPaths().find((candidate) => existsSync(candidate));
}

function browserPaths(): string[] {
  if (process.platform === "win32") {
    const roots = [
      process.env.PROGRAMFILES,
      process.env["PROGRAMFILES(X86)"],
      process.env.LOCALAPPDATA,
    ].filter((root) => root !== undefined);
    return [
      "Google\\Chrome\\Application\\chrome.exe",
      "Microsoft\\Edge\\Application\\msedge.exe",
    ].flatMap((file) => roots.map((root) => path.join(root, file)));
  }
  if (process.platform === "darwin") {
    return ["Google Chrome", "Microsoft Edge", "Chromium"].map(
      (name) => `/Applications/${name}.app/Contents/MacOS/${name}`,
    );
  }
  const folders = (process.env.PATH ?? "").split(path.delimiter);
  return [
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
    "microsoft-edge",
  ].flatMap((name) => folders.map((folder) => path.join(folder, name)));
}
