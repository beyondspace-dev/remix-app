import { createConnection, type Socket } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

import type { BrokerService } from "./broker.js";
import { getReadyDevices, type AndroidDevice } from "./devices.js";
import { isRecord } from "./protocol.js";

const DEVICE_SOCKET = "localabstract:remixapp-manager-v1";
const MANAGEMENT_MAGIC = 0x524d584d;
const MAX_FRAME_BYTES = 512 * 1024 + 64;
const IDLE_TIMEOUT_MS = 20_000;
const PING_INTERVAL_MS = 5000;
const RETRY_DELAY_MS = 3000;
const OUTDATED_RETRY_DELAY_MS = 10_000;

/** Keeps one management link open for every ready ADB device, without a broker. */
export class UsbLinks {
  #links = new Map<string, AbortController>();

  constructor(
    private readonly service: BrokerService,
    private readonly adbPort = Number(
      process.env.ANDROID_ADB_SERVER_PORT ?? 5037,
    ),
  ) {}

  update(devices: AndroidDevice[]): void {
    const ready = new Set(
      getReadyDevices(devices).map((device) => device.serial),
    );
    for (const [serial, abort] of this.#links) {
      if (ready.has(serial)) continue;
      abort.abort();
      this.#links.delete(serial);
      this.service.removeUsb(serial);
    }
    for (const serial of ready) {
      if (this.#links.has(serial)) continue;
      const abort = new AbortController();
      this.#links.set(serial, abort);
      this.service.setUsb(serial, "connecting");
      void this.#run(serial, abort.signal);
    }
  }

  stop(): void {
    this.update([]);
  }

  async #run(serial: string, signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      const state = await this.#session(serial, signal);
      if (signal.aborted) return;
      this.service.setUsb(serial, state);
      await delay(
        state === "outdated" ? OUTDATED_RETRY_DELAY_MS : RETRY_DELAY_MS,
        undefined,
        { signal },
      ).catch(() => undefined);
    }
  }

  async #session(
    serial: string,
    signal: AbortSignal,
  ): Promise<"closed" | "outdated"> {
    const socket = createConnection({ host: "127.0.0.1", port: this.adbPort });
    const abort = () => socket.destroy();
    signal.addEventListener("abort", abort, { once: true });
    socket.on("error", () => undefined);
    socket.setTimeout(IDLE_TIMEOUT_MS, abort);
    let ping: NodeJS.Timeout | undefined;
    try {
      const take = reader(socket);
      for (const service of [`host:transport:${serial}`, DEVICE_SOCKET]) {
        socket.write(
          Buffer.byteLength(service).toString(16).padStart(4, "0") + service,
        );
        if ((await take(4)).toString("ascii") !== "OKAY") return "closed";
      }
      const magic = Buffer.alloc(4);
      magic.writeUInt32BE(MANAGEMENT_MAGIC);
      socket.write(magic);

      const send = (topic: string, data: unknown) => {
        const body = Buffer.from(JSON.stringify({ topic, data }));
        const length = Buffer.alloc(4);
        length.writeUInt32BE(body.length);
        socket.write(Buffer.concat([length, body]));
      };
      while (true) {
        const length = (await take(4)).readUInt32BE(0);
        if (length === 0 || length > MAX_FRAME_BYTES) return "closed";
        const frame: unknown = JSON.parse(
          (await take(length)).toString("utf8"),
        );
        if (!isRecord(frame)) return "closed";
        if (!ping) {
          if (frame.topic !== "hello") return "outdated";
          ping = setInterval(() => send("ping", {}), PING_INTERVAL_MS);
          this.service.setUsb(serial, "connected", send);
        }
        if (typeof frame.topic === "string")
          this.service.receiveUsb(serial, frame.topic, frame.data);
      }
    } catch {
      return "closed";
    } finally {
      clearInterval(ping);
      signal.removeEventListener("abort", abort);
      socket.destroy();
    }
  }
}

function reader(socket: Socket): (size: number) => Promise<Buffer> {
  const chunks = socket[Symbol.asyncIterator]();
  let buffer: Buffer = Buffer.alloc(0);
  return async (size) => {
    while (buffer.length < size) {
      const next = await chunks.next();
      if (next.done) throw new Error("USB link closed");
      buffer = Buffer.concat([buffer, next.value]);
    }
    const taken = buffer.subarray(0, size);
    buffer = buffer.subarray(size);
    return taken;
  };
}
