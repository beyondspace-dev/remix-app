import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";

import { connect as connectMqtt, type MqttClient } from "mqtt";

import {
  channelOf,
  commandTopic,
  COMMAND_EXPIRES_IN_MS,
  historyArgs,
  HOST_COMMANDS,
  ID_PATTERN,
  isRecord,
  sanitizeCapabilities,
  validateArgs,
  type BrokerStatus,
  type CommandDispatch,
  type CommandRecord,
  type CommandRequest,
  type CommandSpec,
  type DeviceView,
  type DispatchResult,
  type LogEntry,
  type Readiness,
  type Snapshot,
  type UsbState,
  usbDeviceId,
} from "./protocol.js";

export interface BrokerConnection {
  url: string;
  siteId: string;
  username: string;
  password?: string;
  clientId: string;
  heartbeatStaleMs: number;
}

type DeviceRecord = Omit<DeviceView, "readiness" | "serial">;

interface UsbLink {
  state: UsbState;
  record?: DeviceRecord;
  /** Registration stored on the device. */
  hello?: unknown;
  send?: (topic: string, data: unknown) => void;
}

interface Target {
  record: DeviceRecord;
  serial?: string;
  send?: UsbLink["send"];
}

const MAX_PAYLOAD_BYTES = 512 * 1024;
const MAX_DEVICES = 1000;
const HISTORY_LIMIT = 500;
const RESPONSE_GRACE_MS = 3000;
const RECONNECT_DELAY_MS = 5000;
const SUBTOPICS = [
  "presence",
  "heartbeat",
  "state/+",
  "capabilities",
  "logs",
  "events",
  "responses",
];

export class BrokerService extends EventEmitter<{
  state: [Snapshot];
  logs: [LogEntry[]];
}> {
  #client?: MqttClient;
  #connection?: BrokerConnection;
  #status: BrokerStatus = { state: "disconnected" };
  #siteId = "default";
  #devices = new Map<string, DeviceRecord>();
  #usb = new Map<string, UsbLink>();
  #history: CommandRecord[] = [];
  #timeouts = new Map<string, NodeJS.Timeout>();
  #reconnectTimer?: NodeJS.Timeout;
  #emitTimer?: NodeJS.Timeout;
  #logTimer?: NodeJS.Timeout;
  #tick?: NodeJS.Timeout;
  #pendingLogs: LogEntry[] = [];
  #logSeq = 0;

  set siteId(siteId: string) {
    this.#siteId = siteId;
    for (const [serial, link] of this.#usb) this.#identify(serial, link);
    this.#scheduleEmit();
  }

  connect(connection: BrokerConnection): void {
    this.disconnect();
    this.#connection = connection;
    this.siteId = connection.siteId;
    this.#updateTick();
    this.#open();
  }

  disconnect(): void {
    clearTimeout(this.#reconnectTimer);
    this.#connection = undefined;
    this.#updateTick();
    this.#closeClient();
    clearTimeout(this.#logTimer);
    this.#logTimer = undefined;
    this.#pendingLogs = [];
    this.#devices.clear();
    const remaining = this.#targets();
    this.#history = this.#history.filter((record) => {
      if (remaining.has(record.deviceId)) return true;
      clearTimeout(this.#timeouts.get(record.id));
      this.#timeouts.delete(record.id);
      return false;
    });
    this.#setStatus({ state: "disconnected" });
  }

  setUsb(serial: string, state: UsbState, send?: UsbLink["send"]): void {
    const link = this.#usb.get(serial);
    if (link?.record) {
      link.record.online = false;
      delete link.record.lastHeartbeatAt;
    }
    this.#usb.set(serial, { ...link, state, send });
    this.#updateTick();
    this.#scheduleEmit();
  }

  removeUsb(serial: string): void {
    this.#usb.delete(serial);
    this.#updateTick();
    this.#scheduleEmit();
  }

  receiveUsb(serial: string, topic: string, data: unknown): void {
    const link = this.#usb.get(serial);
    if (!link) return;
    if (topic === "hello") {
      link.hello = data;
      this.#identify(serial, link);
      this.#scheduleEmit();
    } else if (link.record) this.#apply(link.record, topic, data, false);
  }

  /** Uses the registered ID only when it belongs to this site and is not taken. */
  #identify(serial: string, link: UsbLink): void {
    const { hello } = link;
    if (!isRecord(hello)) return;
    const taken = [...this.#usb.values()].some(
      (other) => other !== link && other.record?.deviceId === hello.deviceId,
    );
    const deviceId =
      hello.siteId === this.#siteId &&
      typeof hello.deviceId === "string" &&
      ID_PATTERN.test(hello.deviceId) &&
      !taken
        ? hello.deviceId
        : usbDeviceId(serial);
    link.record = { ...(link.record ?? emptyRecord(deviceId)), deviceId };
  }

  /** A connected USB link takes precedence over the same device on the broker. */
  #targets(): Map<string, Target> {
    const targets = new Map<string, Target>(
      [...this.#devices].map(([id, record]) => [id, { record }]),
    );
    for (const [serial, { record, send }] of this.#usb) {
      if (!record) continue;
      if (send || !targets.get(record.deviceId)?.record.online)
        targets.set(record.deviceId, { record, serial, send });
    }
    return targets;
  }

  #updateTick(): void {
    if (!this.#connection && this.#usb.size === 0) {
      clearInterval(this.#tick);
      this.#tick = undefined;
    } else this.#tick ??= setInterval(() => this.#scheduleEmit(), 1000);
  }

  snapshot(): Snapshot {
    const now = Date.now();
    return {
      now,
      broker: this.#status,
      usb: Object.fromEntries(
        [...this.#usb].map(([serial, { state }]) => [serial, state]),
      ),
      siteId: this.#siteId,
      devices: [...this.#targets().values()]
        .map(({ record, serial }) => ({
          ...record,
          serial,
          readiness: this.#readiness(record, now),
        }))
        .sort((a, b) => a.deviceId.localeCompare(b.deviceId)),
      history: this.#history,
    };
  }

  send(request: CommandRequest): CommandDispatch {
    if (Buffer.byteLength(JSON.stringify(request.args)) > 60000)
      throw new Error("명령 인자가 너무 큽니다.");
    const targets = this.#resolveTargets(request);
    if (targets.length === 0)
      throw new Error("명령을 보낼 대상 장치가 없습니다.");
    const batchId = randomUUID();
    const results = targets.map(({ deviceId, target }) =>
      target
        ? this.#sendOne(batchId, target, request)
        : { deviceId, ok: false, reason: "알 수 없는 장치" },
    );
    this.#scheduleEmit();
    return { batchId, results };
  }

  #resolveTargets(
    request: CommandRequest,
  ): { deviceId: string; target?: Target }[] {
    const targets = this.#targets();
    if (request.target.kind === "group") {
      const groupId = request.target.groupId;
      return [...targets]
        .filter(([, { record }]) => record.device.groupId === groupId)
        .map(([deviceId, target]) => ({ deviceId, target }));
    }
    return [...new Set(request.target.deviceIds)].map((deviceId) => ({
      deviceId,
      target: targets.get(deviceId),
    }));
  }

  #sendOne(
    batchId: string,
    { record: device, serial, send }: Target,
    request: CommandRequest,
  ): DispatchResult {
    const skip = (reason: string): DispatchResult => {
      this.#record({
        id: randomUUID(),
        batchId,
        deviceId: device.deviceId,
        channel: request.channel,
        type: request.type,
        args: historyArgs(request.type, request.args),
        issuedAt: Date.now(),
        status: "skipped",
        error: reason,
      });
      return { deviceId: device.deviceId, ok: false, reason };
    };
    const spec = this.#findSpec(device, request);
    if (!spec) return skip("장치가 지원하지 않는 명령입니다.");
    const argError = validateArgs(spec, request.args);
    if (argError) return skip(argError);
    const client = this.#client;
    if (!serial && (!client?.connected || this.#status.state !== "connected"))
      return skip("브로커에 연결되어 있지 않습니다.");
    const readiness = this.#readiness(device, Date.now());
    if (readiness !== "ready") return skip(READINESS_REASON[readiness]);

    if (request.channel === "project" && device.runtime.status !== "mounted")
      return skip("프로젝트가 실행 중이 아닙니다.");
    const id = randomUUID();
    const issuedAt = Date.now();
    const payload = {
      id,
      type: request.type,
      projectId: stringOrNull(device.runtime.projectId),
      sessionId: stringOrNull(device.runtime.sessionId),
      sessionRevision: device.runtime.sessionRevision ?? 0,
      runtimeId: stringOrNull(device.runtime.runtimeId),
      issuedAt: issuedAt + (device.clockOffset ?? 0),
      expiresIn: COMMAND_EXPIRES_IN_MS,
      args: request.args,
    };
    this.#record({
      id,
      batchId,
      deviceId: device.deviceId,
      channel: request.channel,
      type: request.type,
      args: historyArgs(request.type, request.args),
      issuedAt,
      status: "pending",
    });
    const topic = commandTopic(request.channel, request.type);
    if (send) send(topic, payload);
    else
      client!.publish(
        `${this.#base(device.deviceId)}/commands/${topic}`,
        JSON.stringify(payload),
        { qos: 1, retain: false },
        (error) => {
          if (error)
            this.#complete(id, device.deviceId, {
              status: "error",
              error: error.message,
            });
        },
      );
    this.#timeouts.set(
      id,
      setTimeout(
        () =>
          this.#complete(
            id,
            device.deviceId,
            { status: "timeout", error: "응답 시간 초과" },
            true,
          ),
        COMMAND_EXPIRES_IN_MS + RESPONSE_GRACE_MS,
      ),
    );
    return { deviceId: device.deviceId, ok: true, commandId: id };
  }

  #findSpec(
    device: DeviceRecord,
    request: CommandRequest,
  ): CommandSpec | undefined {
    const fromCapabilities = device.capabilities.find(
      (spec) =>
        spec.type === request.type && channelOf(spec) === request.channel,
    );
    if (fromCapabilities) return fromCapabilities;
    return request.channel === "host"
      ? HOST_COMMANDS.find((spec) => spec.type === request.type)
      : undefined;
  }

  #record(record: CommandRecord): void {
    this.#history.unshift(record);
    for (const dropped of this.#history.splice(HISTORY_LIMIT)) {
      clearTimeout(this.#timeouts.get(dropped.id));
      this.#timeouts.delete(dropped.id);
    }
  }

  #complete(
    id: string,
    deviceId: string,
    update: Partial<CommandRecord>,
    onlyIfPending = false,
  ): void {
    const record = this.#history.find((entry) => entry.id === id);
    if (!record || record.deviceId !== deviceId) return;
    if (
      onlyIfPending &&
      record.status !== "pending" &&
      record.status !== "accepted"
    )
      return;
    if (
      record.status !== "pending" &&
      record.status !== "accepted" &&
      record.status !== "timeout"
    )
      return;
    if (
      record.status === "timeout" &&
      update.status !== "completed" &&
      update.status !== "failed"
    )
      return;
    if (update.status === "completed" && record.type === "host.preview") {
      for (const older of this.#history)
        if (older.deviceId === deviceId && older.type === record.type)
          delete older.result;
    }
    Object.assign(record, update, { respondedAt: Date.now() });
    if (record.status !== "pending" && record.status !== "accepted") {
      clearTimeout(this.#timeouts.get(id));
      this.#timeouts.delete(id);
    }
    this.#scheduleEmit();
  }

  #open(): void {
    const connection = this.#connection;
    if (!connection) return;
    this.#setStatus({
      state:
        this.#status.state === "disconnected" ? "connecting" : "reconnecting",
      url: connection.url,
    });
    const client = connectMqtt(connection.url, {
      protocolVersion: 4,
      clean: true,
      clientId:
        connection.clientId || `remixapp-manager-${randomUUID().slice(0, 8)}`,
      username: connection.username || undefined,
      password: connection.password || undefined,
      keepalive: 30,
      connectTimeout: 10_000,
      reconnectPeriod: 0,
      queueQoSZero: false,
    });
    this.#client = client;
    client.on("connect", () => {
      const filters = SUBTOPICS.map(
        (sub) => `remixapp/v1/${connection.siteId}/devices/+/${sub}`,
      );
      client.subscribe(filters, { qos: 1 }, (error, grants) => {
        if (this.#client !== client) return;
        if (
          error ||
          !grants ||
          grants.length !== filters.length ||
          grants.some((g) => Number(g.qos) > 2)
        ) {
          this.#setStatus({
            state: "error",
            url: connection.url,
            error: error?.message ?? "관리 토픽 구독 거절",
          });
          client.end(true);
          return;
        }
        this.#setStatus({ state: "connected", url: connection.url });
      });
    });
    client.on("message", (topic, payload, packet) =>
      this.#onMessage(topic, payload, packet.retain),
    );
    client.on("error", (error) => {
      this.#status = { ...this.#status, error: error.message };
      this.#scheduleEmit();
    });
    client.on("close", () => {
      if (this.#client !== client) return;
      this.#closeClient();
      if (!this.#connection) return;
      this.#setStatus({
        state: "reconnecting",
        url: connection.url,
        error: this.#status.error,
      });
      this.#reconnectTimer = setTimeout(() => this.#open(), RECONNECT_DELAY_MS);
    });
  }

  #closeClient(): void {
    for (const device of this.#devices.values()) delete device.lastHeartbeatAt;
    const client = this.#client;
    this.#client = undefined;
    if (!client) return;
    client.removeAllListeners();
    client.on("error", () => undefined);
    client.end(true);
  }

  #base(deviceId: string): string {
    return `remixapp/v1/${this.#connection?.siteId ?? ""}/devices/${deviceId}`;
  }

  #onMessage(topic: string, payload: Buffer, retained: boolean): void {
    const prefix = `remixapp/v1/${this.#connection?.siteId}/devices/`;
    if (!topic.startsWith(prefix) || payload.length > MAX_PAYLOAD_BYTES) return;
    const rest = topic.slice(prefix.length);
    const slash = rest.indexOf("/");
    const deviceId = rest.slice(0, slash);
    const sub = rest.slice(slash + 1);
    if (slash <= 0 || !ID_PATTERN.test(deviceId)) return;

    let data: unknown = null;
    if (payload.length > 0) {
      const text = payload.toString("utf8");
      try {
        data = JSON.parse(text);
      } catch {
        if (sub !== "logs" && sub !== "events") return;
        data = text;
      }
    }

    const device = this.#device(deviceId);
    if (!device) return;
    if (
      (sub === "logs" || sub === "events") &&
      this.#targets().get(deviceId)?.send
    )
      return;
    this.#apply(device, sub, data, retained);
  }

  #apply(
    device: DeviceRecord,
    sub: string,
    data: unknown,
    retained: boolean,
  ): void {
    const { deviceId } = device;
    const now = Date.now();
    if (!retained) device.lastSeenAt = now;

    switch (sub) {
      case "presence":
        device.online = isRecord(data) && data.online === true;
        device.presenceBootId = isRecord(data)
          ? stringOrUndefined(data.bootId)
          : undefined;
        break;
      case "heartbeat":
        if (retained || !isRecord(data)) return;
        device.lastHeartbeatAt = now;
        device.heartbeatBootId = stringOrUndefined(data.bootId);
        device.clockOffset =
          typeof data.time === "number" ? data.time - now : undefined;
        break;
      case "state/device":
        device.device = isRecord(data) ? data : {};
        break;
      case "state/runtime":
        device.runtime = isRecord(data) ? data : {};
        break;
      case "state/project":
        device.project = data;
        break;
      case "capabilities":
        device.capabilities = sanitizeCapabilities(data);
        break;
      case "logs":
      case "events":
        if (!retained)
          this.#pushLogs(deviceId, sub === "logs" ? "log" : "event", data);
        return;
      case "responses":
        if (retained) return;
        if (
          isRecord(data) &&
          typeof data.id === "string" &&
          (data.status === "accepted" ||
            data.status === "completed" ||
            data.status === "failed")
        ) {
          this.#complete(data.id, deviceId, {
            status: data.status,
            result: data.result,
            error:
              data.error === undefined
                ? undefined
                : typeof data.error === "string"
                  ? data.error
                  : JSON.stringify(data.error),
          });
        }
        return;
      default:
        return;
    }
    this.#scheduleEmit();
  }

  #device(deviceId: string): DeviceRecord | undefined {
    const existing = this.#devices.get(deviceId);
    if (existing) return existing;
    if (this.#devices.size >= MAX_DEVICES) return undefined;
    const created = emptyRecord(deviceId);
    this.#devices.set(deviceId, created);
    return created;
  }

  #readiness(device: DeviceRecord, now: number): Readiness {
    if (!device.online || device.runtime.status === "unavailable")
      return "offline";
    const staleMs = this.#connection?.heartbeatStaleMs ?? 15000;
    if (!device.lastHeartbeatAt || now - device.lastHeartbeatAt > staleMs)
      return "stale";
    if (
      !device.presenceBootId ||
      device.presenceBootId !== device.heartbeatBootId
    )
      return "bootMismatch";
    return "ready";
  }

  #pushLogs(deviceId: string, kind: LogEntry["kind"], data: unknown): void {
    for (const item of Array.isArray(data) ? data.slice(0, 200) : [data]) {
      const message = isRecord(item)
        ? String(
            item.message ??
              item.msg ??
              item.type ??
              item.event ??
              JSON.stringify(item),
          )
        : typeof item === "string"
          ? item
          : JSON.stringify(item);
      this.#pendingLogs.push({
        seq: ++this.#logSeq,
        at: Date.now(),
        deviceId,
        kind,
        level:
          isRecord(item) && typeof item.level === "string"
            ? item.level
            : undefined,
        message: message.slice(0, 4000),
        data: item,
      });
    }
    this.#logTimer ??= setTimeout(() => {
      this.#logTimer = undefined;
      const batch = this.#pendingLogs.splice(0);
      if (batch.length) this.emit("logs", batch);
    }, 250);
  }

  #setStatus(status: BrokerStatus): void {
    this.#status = status;
    this.#scheduleEmit();
  }

  #scheduleEmit(): void {
    this.#emitTimer ??= setTimeout(() => {
      this.#emitTimer = undefined;
      this.emit("state", this.snapshot());
    }, 150);
  }
}

const READINESS_REASON: Record<Exclude<Readiness, "ready">, string> = {
  offline: "장치가 오프라인입니다.",
  stale: "하트비트가 만료되었습니다.",
  bootMismatch: "부트 ID가 일치하지 않습니다.",
};

function emptyRecord(deviceId: string): DeviceRecord {
  return {
    deviceId,
    online: false,
    device: {},
    runtime: {},
    project: null,
    capabilities: [],
  };
}

function stringOrUndefined(value: unknown): string | undefined {
  return typeof value === "string" && value.length <= 256 ? value : undefined;
}

function stringOrNull(value: unknown): string | null {
  return stringOrUndefined(value) ?? null;
}
