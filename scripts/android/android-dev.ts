#!/usr/bin/env node

import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  installAndLaunchAndroidHost,
  listDevices,
  removeReverseTcpPort,
  resolveAdb,
  reverseTcpPort,
  selectAndroidDevice,
  type AndroidDevice,
} from "@remixapp/manager";

const HOST = "127.0.0.1";
const PORT = 5173;
const root = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const appDir = path.join(root, "packages", "app");
const androidDir = path.join(appDir, "android");
const generatedSourceDir = path.join(
  androidDir,
  "app",
  "build",
  "remixapp-live-reload",
);
const pnpmCli = process.env.npm_execpath?.endsWith(".cjs")
  ? process.env.npm_execpath
  : undefined;
const pnpm = pnpmCli
  ? process.execPath
  : process.platform === "win32"
    ? "pnpm.cmd"
    : "pnpm";
const pnpmArgs = pnpmCli ? [pnpmCli] : [];
const gradle = path.join(
  androidDir,
  process.platform === "win32" ? "gradlew.bat" : "gradlew",
);

let vite: ChildProcess | undefined;
let adbPath: string | undefined;
let device: AndroidDevice | undefined;
let reverseInstalled = false;
let requestedExitCode: number | undefined;

try {
  adbPath = resolveAdb();
  device = await selectAndroidDevice(listDevices(adbPath));
  console.log(`Using Android device: ${device.serial}`);

  runCommand(pnpm, [...pnpmArgs, "--filter", "@remixapp/app...", "build"], {
    cwd: root,
  });
  runCommand(pnpm, [...pnpmArgs, "--filter", "@remixapp/app", "cap:sync"], {
    cwd: root,
  });

  createLiveReloadSource();
  runCommand(
    gradle,
    [
      ":app:assembleLiveReload",
      `-PremixLiveReloadSourceDir=${generatedSourceDir}`,
    ],
    { cwd: androidDir },
  );

  const apkPath = findLiveReloadApk();
  reverseTcpPort(adbPath, device.serial, PORT);
  reverseInstalled = true;

  vite = spawn(
    pnpm,
    [
      ...pnpmArgs,
      "--filter",
      "@remixapp/app",
      "dev",
      "--host",
      HOST,
      "--port",
      String(PORT),
      "--strictPort",
    ],
    {
      cwd: root,
      shell: process.platform === "win32" && !pnpmCli,
      stdio: "inherit",
    },
  );
  const viteExit = waitForExit(vite);
  installSignalHandlers();
  await waitForServer(vite);

  installAndLaunchAndroidHost({
    adbPath,
    deviceSerial: device.serial,
    apkPath,
  });

  console.log(`Live reload ready on ${device.serial}. Press Ctrl+C to stop.`);
  const code = await viteExit;
  if (requestedExitCode === undefined && code !== 0) {
    throw new Error(`Vite exited with code ${code ?? 1}.`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  if (reverseInstalled && adbPath && device) {
    removeReverseTcpPort(adbPath, device.serial, PORT);
  }

  if (requestedExitCode !== undefined) {
    process.exitCode = requestedExitCode;
  }
}

function createLiveReloadSource(): void {
  const mainConfigPath = path.join(
    androidDir,
    "app",
    "src",
    "main",
    "assets",
    "capacitor.config.json",
  );
  const config = JSON.parse(readFileSync(mainConfigPath, "utf8")) as {
    server?: Record<string, unknown>;
  };
  config.server = {
    ...config.server,
    url: `http://${HOST}:${PORT}`,
  };

  const assetsDir = path.join(generatedSourceDir, "assets");
  mkdirSync(assetsDir, { recursive: true });
  writeFileSync(
    path.join(assetsDir, "capacitor.config.json"),
    `${JSON.stringify(config, null, 2)}\n`,
    "utf8",
  );
  writeFileSync(
    path.join(generatedSourceDir, "AndroidManifest.xml"),
    `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application android:usesCleartextTraffic="true" />
</manifest>
`,
    "utf8",
  );
}

function findLiveReloadApk(): string {
  const outputDir = path.join(
    androidDir,
    "app",
    "build",
    "outputs",
    "apk",
    "liveReload",
  );
  const apks = findFiles(outputDir, (name) => name.endsWith(".apk"));
  if (apks.length !== 1) {
    throw new Error(
      `Expected one live reload APK in ${outputDir}, found ${apks.length}.`,
    );
  }
  return apks[0];
}

function findFiles(
  directory: string,
  accept: (name: string) => boolean,
): string[] {
  const matches: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      matches.push(...findFiles(entryPath, accept));
    } else if (accept(entry.name)) {
      matches.push(entryPath);
    }
  }
  return matches;
}

function waitForServer(child: ChildProcess): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeoutAt = Date.now() + 30_000;
    let timer: NodeJS.Timeout | undefined;

    const onExit = (code: number | null) => {
      if (timer) clearTimeout(timer);
      reject(new Error(`Vite exited before startup with code ${code ?? 1}.`));
    };
    child.once("exit", onExit);

    const connect = () => {
      const socket = net.createConnection({ host: HOST, port: PORT });
      socket.once("connect", () => {
        socket.destroy();
        child.off("exit", onExit);
        resolve();
      });
      socket.once("error", () => {
        socket.destroy();
        if (Date.now() >= timeoutAt) {
          child.off("exit", onExit);
          reject(new Error(`Vite did not start on ${HOST}:${PORT}.`));
          return;
        }
        timer = setTimeout(connect, 200);
      });
    };

    connect();
  });
}

function waitForExit(child: ChildProcess): Promise<number | null> {
  return new Promise((resolve) => {
    child.once("exit", (code) => resolve(code));
  });
}

function installSignalHandlers(): void {
  process.once("SIGINT", () => stop(130));
  process.once("SIGTERM", () => stop(143));
}

function stop(exitCode: number): void {
  requestedExitCode = exitCode;
  if (vite && !vite.killed) {
    vite.kill();
  }
}

function runCommand(
  command: string,
  args: string[],
  options: { cwd: string },
): void {
  const useWindowsShell =
    process.platform === "win32" && /\.(?:bat|cmd)$/i.test(command);
  const executable = useWindowsShell
    ? [command, ...args].map(quoteWindowsShellArg).join(" ")
    : command;
  const result = spawnSync(executable, useWindowsShell ? [] : args, {
    cwd: options.cwd,
    shell: useWindowsShell,
    stdio: "inherit",
  });

  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(
      `Command failed with code ${result.status ?? 1}: ${command} ${args.join(" ")}`,
    );
  }
}

function quoteWindowsShellArg(value: string): string {
  if (!/[\s"&|<>^()]/.test(value)) {
    return value;
  }
  return `"${value.replaceAll('"', '""')}"`;
}
