import { EventEmitter } from "node:events";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import {
  resolveAdb,
  watchDevices,
  type ManagementConfig,
} from "@remixapp/manager";
import type { Task } from "./adb-worker";
import type { AdbDeviceInfo, AdbJobEvent, AdbStatus } from "../shared/protocol";

export class AdbService extends EventEmitter<{
  status: [AdbStatus];
  job: [AdbJobEvent];
}> {
  #status: AdbStatus = { devices: [] };
  #abort?: AbortController;
  #busy = new Set<string>();

  constructor(private readonly configuredPath: () => string) {
    super();
  }

  get status(): AdbStatus {
    return this.#status;
  }

  start(): void {
    this.stop();
    const abort = new AbortController();
    this.#abort = abort;
    void this.#watch(abort.signal);
  }

  stop(): void {
    this.#abort?.abort();
    this.#abort = undefined;
  }

  restart(): void {
    this.#status = { devices: [] };
    this.start();
  }

  async #watch(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      try {
        const adbPath = this.#adbPath();
        this.#update({ adbPath, error: undefined });
        for await (const devices of watchDevices(adbPath, { signal })) {
          this.#update({ devices });
        }
      } catch (error) {
        if (signal.aborted) return;
        this.#update({ error: message(error), devices: [] });
      }
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }

  #update(patch: Partial<AdbStatus>): void {
    this.#status = { ...this.#status, ...patch };
    this.emit("status", this.#status);
  }

  #adbPath(): string {
    const configured = this.configuredPath();
    if (configured) return configured;
    if (!this.#status.adbPath) this.#status.adbPath = resolveAdb();
    return this.#status.adbPath;
  }

  #requireReady(serial: string): string {
    const device = this.#status.devices.find(
      (candidate) => candidate.serial === serial,
    );
    if (!device)
      throw new Error(`연결된 ADB 장치를 찾을 수 없습니다: ${serial}`);
    if (device.state !== "device")
      throw new Error(`ADB 장치가 준비되지 않았습니다: ${device.state}`);
    return this.#adbPath();
  }

  #run<T>(task: Task): Promise<T> {
    return new Promise((resolve, reject) => {
      const worker = new Worker(join(__dirname, "adb-worker.cjs"), {
        workerData: task,
      });
      worker.on("message", (message) => {
        if (message.progress) {
          this.emit("job", {
            serial: task.deviceSerial,
            job: "deploy",
            ...message.progress,
          });
        } else if (message.error !== undefined)
          reject(new Error(message.error));
        else resolve(message.result);
      });
      worker.once("error", reject);
      worker.once("exit", (code) =>
        reject(new Error("ADB worker exited without a result (" + code + ")")),
      );
    });
  }

  inspect(serial: string): Promise<AdbDeviceInfo> {
    return this.#run({
      job: "inspect",
      adbPath: this.#requireReady(serial),
      deviceSerial: serial,
    });
  }

  provision(serial: string, config: ManagementConfig) {
    return this.#exclusive(serial, "provision", () =>
      this.#run<void>({
        job: "provision",
        adbPath: this.#requireReady(serial),
        deviceSerial: serial,
        config,
      }),
    );
  }

  installHost(serial: string, apkPath: string, setDeviceOwner: boolean) {
    return this.#exclusive(serial, "host", () =>
      this.#run<void>({
        job: "host",
        adbPath: this.#requireReady(serial),
        deviceSerial: serial,
        apkPath,
        setDeviceOwner,
      }),
    );
  }

  deploy(serial: string, packagePath: string) {
    return this.#exclusive(serial, "deploy", () =>
      this.#run<string>({
        job: "deploy",
        adbPath: this.#requireReady(serial),
        deviceSerial: serial,
        packagePath,
      }),
    );
  }

  async #exclusive(
    serial: string,
    job: AdbJobEvent["job"],
    task: () => Promise<void | string>,
  ): Promise<void> {
    if (this.#busy.has(serial))
      throw new Error("이 장치에서 다른 ADB 작업이 진행 중입니다.");
    this.#busy.add(serial);
    this.emit("job", { serial, job, phase: "starting" });
    try {
      const result = await task();
      this.emit("job", { serial, job, phase: result ?? "done" });
    } catch (error) {
      this.emit("job", { serial, job, phase: "failed", error: message(error) });
      throw error;
    } finally {
      this.#busy.delete(serial);
    }
  }
}

export function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
