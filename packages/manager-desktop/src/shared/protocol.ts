export * from "@remixapp/manager/protocol";
import type {
  CommandRequest,
  CommandDispatch,
  LogEntry,
  Snapshot,
} from "@remixapp/manager/protocol";
export interface PublicSettings {
  role: "viewer" | "operator" | "admin";
  broker: {
    url: string;
    siteId: string;
    username: string;
    clientId: string;
    hasPassword: boolean;
  };
  adbPath: string;
  heartbeatStaleMs: number;
  secureStorage: boolean;
}

export interface SettingsInput {
  broker: { url: string; siteId: string; username: string; clientId: string };
  adbPath: string;
  heartbeatStaleMs: number;
  password?: string | null;
}

export interface AdbDevice {
  serial: string;
  state: string;
  model?: string;
  product?: string;
  device?: string;
  transportId?: number;
}

export interface AdbDeviceInfo extends AdbDevice {
  androidVersion?: string;
  deviceOwner?: string;
  remix: {
    installed: boolean;
    running: boolean;
    versionName?: string;
    versionCode?: number;
  };
}

export interface AdbStatus {
  adbPath?: string;
  error?: string;
  devices: AdbDevice[];
}

export interface ProvisionRequest {
  serial: string;
  deviceId: string;
  groupId: string;
  deviceName: string;
  username: string;
  password: string;
}

export interface AdbJobEvent {
  serial: string;
  job: "deploy" | "host" | "provision";
  phase: string;
  transferred?: number;
  total?: number;
  error?: string;
}

export interface OperationResult {
  ok: boolean;
  error?: string;
  canceled?: boolean;
}

export interface ManagerEvents {
  state: Snapshot;
  logs: LogEntry[];
  adb: AdbStatus;
  "adb-job": AdbJobEvent;
}

export interface HostRelease {
  version: string;
  url: string;
  checksum: string;
}

export interface ManagerApi {
  hostReleases(): Promise<HostRelease[]>;
  getLogs(): Promise<LogEntry[]>;
  getSettings(): Promise<PublicSettings>;
  saveSettings(input: SettingsInput): Promise<PublicSettings>;
  connect(): Promise<OperationResult>;
  disconnect(): Promise<OperationResult>;
  getSnapshot(): Promise<Snapshot>;
  sendCommand(request: CommandRequest): Promise<CommandDispatch>;
  exportReport(): Promise<OperationResult>;
  openPlatformTools(): Promise<void>;
  pickAdb(): Promise<string | undefined>;
  getAdbStatus(): Promise<AdbStatus>;
  inspectAdbDevice(serial: string): Promise<AdbDeviceInfo>;
  provision(request: ProvisionRequest): Promise<OperationResult>;
  installHost(
    serial: string,
    setDeviceOwner: boolean,
  ): Promise<OperationResult>;
  deployPackage(serial: string | string[]): Promise<OperationResult>;
  on<K extends keyof ManagerEvents>(
    event: K,
    listener: (payload: ManagerEvents[K]) => void,
  ): () => void;
}

export const INVOKE_CHANNELS = {
  getLogs: "logs:get",
  getSettings: "settings:get",
  saveSettings: "settings:save",
  connect: "broker:connect",
  disconnect: "broker:disconnect",
  getSnapshot: "state:get",
  sendCommand: "command:send",
  exportReport: "report:export",
  openPlatformTools: "adb:download",
  hostReleases: "host:releases",
  pickAdb: "adb:pick",
  getAdbStatus: "adb:status",
  inspectAdbDevice: "adb:inspect",
  provision: "adb:provision",
  installHost: "adb:install-host",
  deployPackage: "adb:deploy",
} as const satisfies Record<Exclude<keyof ManagerApi, "on">, string>;

export const EVENT_CHANNELS = [
  "state",
  "logs",
  "adb",
  "adb-job",
] as const satisfies readonly (keyof ManagerEvents)[];

export const SERIAL_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
