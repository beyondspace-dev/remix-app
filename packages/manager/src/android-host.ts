import { ManagerError, runAdb } from "./adb.js";

const ANDROID_HOST_APP_ID = "com.fainthit.remix";
const ANDROID_HOST_ACTIVITY = `${ANDROID_HOST_APP_ID}/.MainActivity`;
const ANDROID_HOST_ADMIN = `${ANDROID_HOST_APP_ID}/.RemixDeviceAdminReceiver`;

export interface InstallAndLaunchAndroidHostOptions {
  adbPath: string;
  deviceSerial: string;
  apkPath: string;
  setDeviceOwner?: boolean;
}

export function installAndLaunchAndroidHost(
  options: InstallAndLaunchAndroidHostOptions,
): void {
  const { adbPath, deviceSerial, apkPath, setDeviceOwner = false } = options;

  runAdb(adbPath, ["-s", deviceSerial, "install", "-r", apkPath], {
    stdio: "inherit",
  });
  if (setDeviceOwner) {
    ensureDeviceOwner(adbPath, deviceSerial);
  }
  runAdb(adbPath, [
    "-s",
    deviceSerial,
    "shell",
    "am",
    "force-stop",
    ANDROID_HOST_APP_ID,
  ]);
  runAdb(adbPath, [
    "-s",
    deviceSerial,
    "shell",
    "am",
    "start",
    "-n",
    ANDROID_HOST_ACTIVITY,
  ]);
}

function ensureDeviceOwner(adbPath: string, deviceSerial: string): void {
  const listOwners = () =>
    runAdb(adbPath, [
      "-s",
      deviceSerial,
      "shell",
      "dpm",
      "list-owners",
    ]).stdout;

  if (isAndroidHostDeviceOwner(listOwners())) {
    return;
  }

  runAdb(
    adbPath,
    [
      "-s",
      deviceSerial,
      "shell",
      "dpm",
      "set-device-owner",
      ANDROID_HOST_ADMIN,
    ],
    { stdio: "inherit" },
  );

  if (!isAndroidHostDeviceOwner(listOwners())) {
    throw new ManagerError(`Device Owner setup failed: ${ANDROID_HOST_ADMIN}`);
  }
}

export function isAndroidHostDeviceOwner(output: string): boolean {
  return output
    .split(/\r?\n/)
    .some(
      (line) =>
        line.includes(`admin=${ANDROID_HOST_ADMIN}`) &&
        line.includes(",DeviceOwner"),
    );
}
