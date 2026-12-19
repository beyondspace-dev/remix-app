export const ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;
export const COMMAND_TYPE_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;
export const COMMAND_EXPIRES_IN_MS = 5000;

export interface ParamSpec {
  type: string;
  label?: string;
  required?: boolean;
  min?: number;
  max?: number;
  step?: number;
}

export interface CommandSpec {
  type: string;
  label?: string;
  parameters?: Record<string, ParamSpec>;
  execution?: string;
}

/** Identifies a device that has no registration for this site. */
export function usbDeviceId(serial: string): string {
  return serial.replace(/[^A-Za-z0-9._-]/g, "-").toLowerCase();
}

export type Channel = "host" | "project";

// Also enforced by the Android subscriber. Broker ACLs grant access to each topic.
export function commandTopic(
  channel: Channel,
  type: string,
): Channel | "admin" {
  if (channel === "project") return channel;
  return [
    "project.rollback",
    "project.constants.set",
    "project.reload",
    "device.adminPin.set",
    "device.adminPin.clear",
  ].includes(type)
    ? "admin"
    : "host";
}

/** Arguments kept out of the command history. */
export function historyArgs(
  type: string,
  args: Record<string, unknown>,
): Record<string, unknown> {
  return ["project.constants.set", "device.adminPin.set"].includes(type)
    ? {}
    : args;
}

const unit = (label: string): ParamSpec => ({
  type: "number",
  label,
  required: true,
  min: 0,
  max: 1,
  step: 0.05,
});

export const HOST_COMMANDS: readonly CommandSpec[] = [
  { type: "device.screen.wake", label: "화면 켜기" },
  { type: "device.screen.sleep", label: "화면 끄기" },
  {
    type: "device.screen.setBrightness",
    label: "밝기 설정",
    parameters: { brightness: unit("밝기") },
  },
  {
    type: "device.audio.setVolume",
    label: "볼륨 설정",
    parameters: { volume: unit("볼륨") },
  },
  { type: "device.identify", label: "장치 식별" },
  {
    type: "device.adminPin.set",
    label: "관리자 PIN 설정",
    parameters: {
      pin: { type: "pin", label: "새 PIN (숫자 4~12자리)", required: true },
    },
  },
  { type: "device.adminPin.clear", label: "관리자 PIN 해제" },
  { type: "project.reset", label: "프로젝트 초기화" },
  { type: "project.rollback", label: "이전 버전으로 롤백" },
  { type: "project.getState", label: "프로젝트 상태 조회" },
  {
    type: "session.start",
    label: "세션 시작",
    parameters: {
      sessionId: { type: "string", label: "세션 ID", required: true },
    },
  },
  { type: "session.end", label: "세션 종료" },
  { type: "host.preview", label: "프로젝트 화면 확인" },
  { type: "project.reload", label: "다시 로드" },
  { type: "device.vibration.stop", label: "진동 중지" },
  { type: "host.diagnostics", label: "진단 정보 수집" },
  { type: "host.getLogs", label: "호스트 로그 수집" },
  { type: "project.constants.get", label: "상수 조회" },
  {
    type: "project.constants.set",
    label: "상수 적용",
    parameters: {
      projectId: { type: "string", label: "프로젝트 ID", required: true },
      revision: { type: "json", label: "기준 리비전", required: true },
      overrides: { type: "json", label: "오버라이드", required: true },
    },
  },
];

export function channelOf(spec: CommandSpec): Channel {
  return spec.execution === "host" ? "host" : "project";
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateArgs(spec: CommandSpec, args: unknown): string | null {
  if (!isRecord(args)) return "인자는 객체여야 합니다.";
  const params = spec.parameters ?? {};
  for (const key of Object.keys(args)) {
    if (!Object.hasOwn(params, key)) return `알 수 없는 인자: ${key}`;
  }
  for (const [key, param] of Object.entries(params)) {
    const value = args[key];
    if (value === undefined || value === null || value === "") {
      if (param.required) return `필수 인자 누락: ${param.label ?? key}`;
      continue;
    }
    const error = validateValue(param, value);
    if (error) return `${param.label ?? key}: ${error}`;
  }
  return null;
}

function validateValue(param: ParamSpec, value: unknown): string | null {
  switch (param.type) {
    case "string":
      return typeof value === "string" && value.length <= 4096
        ? null
        : "문자열이어야 합니다.";
    case "pin":
      return typeof value === "string" && /^[0-9]{4,12}$/.test(value)
        ? null
        : "숫자 4~12자리로 입력하세요.";
    case "boolean":
      return typeof value === "boolean" ? null : "참/거짓이어야 합니다.";
    case "integer":
    case "number": {
      if (typeof value !== "number" || !Number.isFinite(value))
        return "숫자여야 합니다.";
      if (param.type === "integer" && !Number.isInteger(value))
        return "정수여야 합니다.";
      if (param.min !== undefined && value < param.min)
        return `${param.min} 이상이어야 합니다.`;
      if (param.max !== undefined && value > param.max)
        return `${param.max} 이하여야 합니다.`;
      return null;
    }
    default:
      return JSON.stringify(value).length <= 256 * 1024
        ? null
        : "값이 너무 큽니다.";
  }
}

export function sanitizeCapabilities(value: unknown): CommandSpec[] {
  if (!isRecord(value) || !Array.isArray(value.commands)) return [];
  const commands: CommandSpec[] = [];
  for (const raw of value.commands.slice(0, 200)) {
    if (
      !isRecord(raw) ||
      typeof raw.type !== "string" ||
      !COMMAND_TYPE_PATTERN.test(raw.type)
    )
      continue;
    const parameters: Record<string, ParamSpec> = Object.create(null);
    if (isRecord(raw.parameters)) {
      for (const [key, p] of Object.entries(raw.parameters).slice(0, 50)) {
        if (!ID_PATTERN.test(key) || !isRecord(p)) continue;
        parameters[key] = {
          type: typeof p.type === "string" ? p.type : "json",
          label: typeof p.label === "string" ? p.label : undefined,
          required: p.required === true,
          min: typeof p.min === "number" ? p.min : undefined,
          max: typeof p.max === "number" ? p.max : undefined,
          step: typeof p.step === "number" ? p.step : undefined,
        };
      }
    }
    commands.push({
      type: raw.type,
      label: typeof raw.label === "string" ? raw.label : undefined,
      parameters,
      execution:
        typeof raw.execution === "string" && raw.execution !== "host"
          ? raw.execution
          : undefined,
    });
  }
  return commands;
}

export type BrokerState =
  "disconnected" | "connecting" | "connected" | "reconnecting" | "error";

export interface BrokerStatus {
  state: BrokerState;
  url?: string;
  error?: string;
}

export type Readiness = "ready" | "stale" | "offline" | "bootMismatch";

export type UsbState = "connecting" | "connected" | "closed" | "outdated";

export interface DeviceView {
  deviceId: string;
  /** ADB serial while the device is managed over USB instead of the broker. */
  serial?: string;
  online: boolean;
  presenceBootId?: string;
  heartbeatBootId?: string;
  lastHeartbeatAt?: number;
  /** Device clock minus this computer's clock, in milliseconds. */
  clockOffset?: number;
  lastSeenAt?: number;
  device: Record<string, unknown>;
  runtime: Record<string, unknown>;
  project: unknown;
  capabilities: CommandSpec[];
  readiness: Readiness;
}

export type CommandStatus =
  "pending" | "ok" | "error" | "timeout" | "skipped" | string;

export interface CommandRecord {
  id: string;
  batchId: string;
  deviceId: string;
  channel: Channel;
  type: string;
  args: Record<string, unknown>;
  issuedAt: number;
  status: CommandStatus;
  respondedAt?: number;
  result?: unknown;
  error?: string;
}

export interface Snapshot {
  now: number;
  broker: BrokerStatus;
  /** Management link state by ADB serial. */
  usb: Record<string, UsbState>;
  siteId: string;
  devices: DeviceView[];
  history: CommandRecord[];
}

export interface LogEntry {
  seq: number;
  at: number;
  deviceId: string;
  kind: "log" | "event";
  level?: string;
  message: string;
  data: unknown;
}

export type CommandTarget =
  { kind: "devices"; deviceIds: string[] } | { kind: "group"; groupId: string };

export interface CommandRequest {
  target: CommandTarget;
  channel: Channel;
  type: string;
  args: Record<string, unknown>;
}

export interface DispatchResult {
  deviceId: string;
  ok: boolean;
  commandId?: string;
  reason?: string;
}

export interface CommandDispatch {
  batchId: string;
  results: DispatchResult[];
}
