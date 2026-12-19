import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { parentPort, workerData } from "node:worker_threads";
import {
  configureManagement,
  deployProject,
  inspectDevice,
  installAndLaunchAndroidHost,
  type ManagementConfig,
} from "@remixapp/manager";

export type Task = { adbPath: string; deviceSerial: string } & (
  | { job: "inspect" }
  | { job: "provision"; config: ManagementConfig }
  | { job: "host"; apkPath: string; setDeviceOwner: boolean }
  | { job: "deploy"; packagePath: string }
);

// ADB includes blocking child processes. Keep them off the MQTT and UI event loop.
async function run(task: Task) {
  switch (task.job) {
    case "inspect":
      return inspectDevice(task.adbPath, task.deviceSerial);
    case "provision":
      return configureManagement(task);
    case "host":
      return installAndLaunchAndroidHost(task);
    case "deploy": {
      const { packagePath, adbPath, deviceSerial } = task;
      const { size } = await stat(packagePath);
      parentPort!.postMessage({ progress: { phase: "hashing" } });
      const hash = createHash("sha256");
      for await (const part of createReadStream(packagePath)) hash.update(part);
      return deployProject({
        adbPath,
        deviceSerial,
        size,
        sha256: hash.digest("hex"),
        source: createReadStream(packagePath),
        onProgress: (progress) => parentPort!.postMessage({ progress }),
      });
    }
  }
}

run(workerData).then(
  (result) => parentPort!.postMessage({ result }),
  (error) =>
    parentPort!.postMessage({
      error: error instanceof Error ? error.message : String(error),
    }),
);
