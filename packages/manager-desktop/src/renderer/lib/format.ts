import {
  isRecord,
  type BrokerState,
  type CommandStatus,
  type DeviceView,
  type Readiness,
  type UsbState,
} from "../../shared/protocol";

export type Tone = "ok" | "warn" | "bad" | "info" | "muted";

export const READINESS: Record<Readiness, { label: string; tone: Tone }> = {
  ready: { label: "명령 가능", tone: "ok" },
  stale: { label: "하트비트 만료", tone: "warn" },
  bootMismatch: { label: "부트 불일치", tone: "warn" },
  offline: { label: "오프라인", tone: "bad" },
};

export const BROKER: Record<BrokerState, { label: string; tone: Tone }> = {
  connected: { label: "연결됨", tone: "ok" },
  connecting: { label: "연결 중", tone: "info" },
  reconnecting: { label: "재연결 중", tone: "warn" },
  disconnected: { label: "연결 안 됨", tone: "muted" },
  error: { label: "오류", tone: "bad" },
};

export const USB: Record<UsbState, string> = {
  connecting: "USB 제어 연결 중",
  connected: "USB 제어 가능",
  closed: "Host 앱이 실행되면 USB로 제어할 수 있습니다.",
  outdated: "Host를 업데이트하면 USB로 제어할 수 있습니다.",
};

export function commandStatus(status: CommandStatus): {
  label: string;
  tone: Tone;
} {
  switch (status) {
    case "pending":
      return { label: "대기", tone: "info" };
    case "ok":
    case "success":
    case "succeeded":
    case "completed":
    case "done":
      return { label: "성공", tone: "ok" };
    case "accepted":
    case "running":
      return { label: "처리 중", tone: "info" };
    case "timeout":
      return { label: "시간 초과", tone: "warn" };
    case "skipped":
      return { label: "건너뜀", tone: "muted" };
    case "error":
    case "failed":
    case "rejected":
    case "expired":
      return { label: "실패", tone: "bad" };
    default:
      return { label: status, tone: "info" };
  }
}

export function str(value: unknown): string | undefined {
  if (typeof value === "string" && value) return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

const MIN_WEBVIEW_MAJOR = 140;

export interface WebViewInfo {
  version?: string;
  outdated: boolean;
  /** What the operator can do about an outdated version. */
  fix: string;
}

/** Vendor packages use their own version numbers, so only Chromium-numbered ones are judged. */
export function webViewOf(device: DeviceView): WebViewInfo {
  const version = str(device.device.webViewVersion);
  const name = str(device.device.webViewPackage) ?? "";
  const chrome = /^com\.(android\.chrome|chrome\.)/.test(name);
  const google = name.startsWith("com.google.android.webview");
  const judged = chrome || google || name === "com.android.webview";
  const outdated =
    judged && version !== undefined && parseInt(version) < MIN_WEBVIEW_MAJOR;
  return {
    version,
    outdated,
    fix:
      chrome || google
        ? `기기에서 Play 스토어에 로그인해 ${chrome ? "Chrome" : "Android 시스템 WebView"} 앱을 업데이트하세요. 업데이트한 뒤에는 계정을 제거해도 설치된 버전이 유지됩니다.`
        : "Play 스토어로 업데이트할 수 없는 WebView입니다. 기기의 시스템 업데이트를 확인하세요.",
  };
}

export const WEBVIEW_RESPONSE: Record<string, string> = {
  responsive: "정상",
  stale: "응답 지연",
  unavailable: "프로젝트 실행 전",
};

export interface FlowView {
  name: string;
  label: string;
  current: string;
  states: { id: string; label: string; disabled: boolean }[];
}

export function flowsOf(value: unknown): FlowView[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((flow) => {
    const name = isRecord(flow) && str(flow.name);
    if (!name || !Array.isArray(flow.states)) return [];
    return {
      name,
      label: str(flow.label) ?? name,
      current: str(flow.current) ?? "",
      states: flow.states.flatMap((state: unknown) => {
        const id = isRecord(state) && str(state.id);
        return id
          ? {
              id,
              label: str(state.label) ?? id,
              disabled: state.disabled === true,
            }
          : [];
      }),
    };
  });
}

export function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

export function percent(value: unknown): string {
  const n = num(value);
  return n === undefined ? "—" : `${Math.round(n <= 1 ? n * 100 : n)}%`;
}

export function ago(at: number | undefined, now: number): string {
  if (!at) return "—";
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 60) return `${seconds}초 전`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}분 전`;
  return `${Math.floor(seconds / 3600)}시간 전`;
}

export function time(at: number | undefined): string {
  return at ? new Date(at).toTimeString().slice(0, 8) : "—";
}

export function json(value: unknown): string {
  if (value === undefined) return "—";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function errorText(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
}

export function sessionId(prefix: string): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return `${prefix.replace(/[^A-Za-z0-9._-]/g, "") || "session"}-${stamp}`;
}
