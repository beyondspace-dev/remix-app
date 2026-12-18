import type {
  AdbJobEvent,
  AdbStatus,
  CommandDispatch,
  CommandRecord,
  CommandRequest,
  CommandTarget,
  DeviceView,
  LogEntry,
  PublicSettings,
  Snapshot,
} from "../../shared/protocol";
import { errorText, str, type Tone } from "./format";

export const api = window.manager;

export type View =
  "dashboard" | "groups" | "commands" | "reports" | "logs" | "adb" | "settings";

export interface GroupView {
  groupId: string;
  assigned: boolean;
  devices: DeviceView[];
  ready: number;
  online: number;
  sessions: string[];
  builds: string[];
}

interface Toast {
  id: number;
  tone: Tone;
  text: string;
}

const LOG_LIMIT = 3000;
const UNASSIGNED = "미지정";

class ManagerStore {
  snapshot = $state.raw<Snapshot>({
    now: Date.now(),
    broker: { state: "disconnected" },
    siteId: "",
    devices: [],
    history: [],
  });
  logs = $state.raw<LogEntry[]>([]);
  adb = $state.raw<AdbStatus>({ devices: [] });
  jobs = $state<Record<string, AdbJobEvent>>({});
  settings = $state.raw<PublicSettings | null>(null);
  toasts = $state<Toast[]>([]);
  view = $state<View>("dashboard");
  selectedId = $state<string | null>(null);

  selected = $derived(
    this.snapshot.devices.find(
      (device) => device.deviceId === this.selectedId,
    ) ?? null,
  );
  groups = $derived(buildGroups(this.snapshot.devices));
  connected = $derived(this.snapshot.broker.state === "connected");
  #toastSeq = 0;

  async init(): Promise<void> {
    api.on("state", (snapshot) => (this.snapshot = snapshot));
    api.on(
      "logs",
      (entries) =>
        (this.logs = [...entries.reverse(), ...this.logs].slice(0, LOG_LIMIT)),
    );
    api.on("adb", (status) => (this.adb = status));
    api.on("adb-job", (job) => (this.jobs[job.serial] = job));
    const [snapshot, settings, adb] = await Promise.all([
      api.getSnapshot(),
      api.getSettings(),
      api.getAdbStatus(),
    ]);
    this.snapshot = snapshot;
    this.settings = settings;
    this.logs = [...this.logs, ...(await api.getLogs())];
    this.adb = adb;
  }

  toast(tone: Tone, text: string): void {
    const id = ++this.#toastSeq;
    this.toasts.push({ id, tone, text });
    setTimeout(
      () => (this.toasts = this.toasts.filter((toast) => toast.id !== id)),
      tone === "bad" ? 7000 : 3500,
    );
  }

  async send(
    target: CommandTarget,
    type: string,
    args: Record<string, unknown> = {},
    channel: CommandRequest["channel"] = "host",
  ): Promise<CommandDispatch | undefined> {
    try {
      const dispatch = await api.sendCommand({ target, type, args, channel });
      const sent = dispatch.results.filter((result) => result.ok).length;
      const skipped = dispatch.results.filter((result) => !result.ok);
      if (skipped.length === 0) this.toast("ok", `${type} → ${sent}대 전송`);
      else if (sent === 0)
        this.toast(
          "bad",
          `${type} 전송 실패: ${skipped[0].deviceId} — ${skipped[0].reason}`,
        );
      else
        this.toast(
          "warn",
          `${type} → ${sent}대 전송, ${skipped.length}대 건너뜀`,
        );
      return dispatch;
    } catch (error) {
      this.toast("bad", errorText(error));
      return undefined;
    }
  }

  sendTo(
    deviceId: string,
    type: string,
    args: Record<string, unknown> = {},
    channel: CommandRequest["channel"] = "host",
  ) {
    return this.send(
      { kind: "devices", deviceIds: [deviceId] },
      type,
      args,
      channel,
    );
  }

  groupTarget(group: GroupView): CommandTarget {
    return group.assigned
      ? { kind: "group", groupId: group.groupId }
      : {
          kind: "devices",
          deviceIds: group.devices.map((device) => device.deviceId),
        };
  }

  latest(deviceId: string, type: string): CommandRecord | undefined {
    return this.snapshot.history.find(
      (record) =>
        record.deviceId === deviceId &&
        record.channel === "host" &&
        record.type === type &&
        record.status !== "skipped",
    );
  }

  open(deviceId: string): void {
    this.selectedId = deviceId;
  }
}

export function deviceName(device: DeviceView): string {
  return str(device.device.deviceName) ?? device.deviceId;
}

function buildGroups(devices: DeviceView[]): GroupView[] {
  const map = new Map<string, GroupView>();
  for (const device of devices) {
    const groupId = str(device.device.groupId) ?? UNASSIGNED;
    let group = map.get(groupId);
    if (!group) {
      group = {
        groupId,
        assigned: groupId !== UNASSIGNED,
        devices: [],
        ready: 0,
        online: 0,
        sessions: [],
        builds: [],
      };
      map.set(groupId, group);
    }
    group.devices.push(device);
    if (device.readiness === "ready") group.ready++;
    if (device.online) group.online++;
    const session =
      device.runtime.sessionState === "running"
        ? str(device.runtime.sessionId)
        : undefined;
    if (session && !group.sessions.includes(session))
      group.sessions.push(session);
    const build = [str(device.runtime.projectId), str(device.runtime.version)]
      .filter(Boolean)
      .join("@");
    if (build && !group.builds.includes(build)) group.builds.push(build);
  }
  return [...map.values()].sort(
    (a, b) =>
      Number(b.assigned) - Number(a.assigned) ||
      a.groupId.localeCompare(b.groupId),
  );
}

export const store = new ManagerStore();
