#!/usr/bin/env node

import { existsSync } from "node:fs";
import { join } from "node:path";

import {
  getReadyDevices,
  installAndLaunchAndroidHost,
  listDevices,
  resolveAdb,
  selectAndroidDevice,
} from "@remixapp/manager";

const root = process.cwd();
const apkPath = join(
  root,
  "packages",
  "app",
  "android",
  "app",
  "build",
  "outputs",
  "apk",
  "debug",
  "app-debug.apk",
);
const installAll = process.argv.includes("--all");
const setDeviceOwner = !process.argv.includes("--no-device-owner");

if (!existsSync(apkPath)) {
  fail(`APK not found: ${apkPath}\nRun "pnpm android:build" first.`);
}

try {
  const adbPath = resolveAdb();
  const devices = listDevices(adbPath);
  const targets = installAll
    ? getReadyDevices(devices)
    : [await selectAndroidDevice(devices)];

  if (targets.length === 0) {
    await selectAndroidDevice(devices);
  }

  for (const device of targets) {
    console.log(`Installing ${apkPath} to ${device.serial}`);
    installAndLaunchAndroidHost({
      adbPath,
      deviceSerial: device.serial,
      apkPath,
      setDeviceOwner,
    });
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
