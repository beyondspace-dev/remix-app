import { app, safeStorage } from "electron";
import {
  chmodSync,
  existsSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { ID_PATTERN, isRecord, type PublicSettings } from "../shared/protocol";

interface StoredSettings {
  version: 1;
  broker: { url: string; siteId: string; username: string; clientId: string };
  adbPath: string;
  heartbeatStaleMs: number;
  passwordEnc?: string;
}

const DEFAULTS: StoredSettings = {
  version: 1,
  broker: {
    url: "mqtts://localhost:8883",
    siteId: "default",
    username: "",
    clientId: "",
  },
  adbPath: "",
  heartbeatStaleMs: 15000,
};

// The local role prevents unintended actions. Only the broker can enforce remote permissions.
const configuredRole = process.env.REMIX_MANAGER_ROLE ?? "admin";
export const role: PublicSettings["role"] =
  configuredRole === "admin" || configuredRole === "operator"
    ? configuredRole
    : "viewer";

export class SettingsError extends Error {}

export class SettingsStore {
  #data: StoredSettings = structuredClone(DEFAULTS);

  get #file(): string {
    return path.join(app.getPath("userData"), "settings.json");
  }

  load(): boolean {
    if (!existsSync(this.#file)) return false;
    try {
      const raw: unknown = JSON.parse(readFileSync(this.#file, "utf8"));
      if (!isRecord(raw)) return false;
      const input = {
        broker: isRecord(raw.broker) ? raw.broker : {},
        adbPath: raw.adbPath,
        heartbeatStaleMs: raw.heartbeatStaleMs,
      };
      this.#data = {
        ...normalize(input, DEFAULTS),
        passwordEnc:
          typeof raw.passwordEnc === "string" ? raw.passwordEnc : undefined,
      };
      return true;
    } catch {
      this.#data = structuredClone(DEFAULTS);
      return false;
    }
  }

  get data(): Readonly<StoredSettings> {
    return this.#data;
  }

  toPublic(): PublicSettings {
    const { broker, adbPath, heartbeatStaleMs, passwordEnc } = this.#data;
    return {
      broker: { ...broker, hasPassword: Boolean(passwordEnc) },
      adbPath,
      heartbeatStaleMs,
      role,
      secureStorage: secureStorageAvailable(),
    };
  }

  save(input: unknown): PublicSettings {
    if (!isRecord(input) || !isRecord(input.broker))
      throw new SettingsError("설정 형식이 올바르지 않습니다.");
    const next: StoredSettings = {
      ...normalize(input, null),
      passwordEnc: this.#data.passwordEnc,
    };
    if (
      next.broker.url !== this.#data.broker.url ||
      next.broker.username !== this.#data.broker.username
    ) {
      next.passwordEnc = undefined;
    }
    if (input.password === null) {
      next.passwordEnc = undefined;
    } else if (
      typeof input.password === "string" &&
      input.password.length > 0
    ) {
      if (input.password.length > 1024)
        throw new SettingsError("비밀번호가 너무 깁니다.");
      if (!secureStorageAvailable())
        throw new SettingsError(
          "OS 보안 저장소를 사용할 수 없어 비밀번호를 저장할 수 없습니다.",
        );
      next.passwordEnc = safeStorage
        .encryptString(input.password)
        .toString("base64");
    }
    if (
      next.broker.url.startsWith("mqtt:") &&
      (next.passwordEnc || next.broker.username)
    )
      throw new SettingsError("계정 인증은 mqtts:// 주소를 사용하세요.");
    this.#data = next;
    this.#persist();
    return this.toPublic();
  }

  password(): string | undefined {
    if (!this.#data.passwordEnc || !secureStorageAvailable()) return undefined;
    try {
      return safeStorage.decryptString(
        Buffer.from(this.#data.passwordEnc, "base64"),
      );
    } catch {
      return undefined;
    }
  }

  #persist(): void {
    const tmp = `${this.#file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.#data, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
    renameSync(tmp, this.#file);
    try {
      chmodSync(this.#file, 0o600);
    } catch {
      return;
    }
  }
}

function secureStorageAvailable(): boolean {
  if (!safeStorage.isEncryptionAvailable()) return false;
  return !(
    process.platform === "linux" &&
    safeStorage.getSelectedStorageBackend() === "basic_text"
  );
}

function normalize(
  input: Record<string, unknown>,
  fallback: StoredSettings | null,
): StoredSettings {
  const broker = isRecord(input.broker) ? input.broker : {};
  const pick = (
    value: unknown,
    def: string | undefined,
    max: number,
    label: string,
  ): string => {
    if (typeof value === "string" && value.length <= max) return value.trim();
    if (def !== undefined) return def;
    throw new SettingsError(`${label} 값이 올바르지 않습니다.`);
  };
  const url = pick(broker.url, fallback?.broker.url, 2048, "브로커 주소");
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    if (fallback) return structuredClone(fallback);
    throw new SettingsError("브로커 주소가 올바른 URL이 아닙니다.");
  }
  if (
    !["mqtt:", "mqtts:"].includes(parsed.protocol) ||
    !parsed.hostname ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    (parsed.pathname && parsed.pathname !== "/")
  ) {
    if (fallback) return structuredClone(fallback);
    throw new SettingsError(
      "브로커 주소는 인증 정보와 경로가 없는 mqtt 또는 mqtts 주소여야 합니다.",
    );
  }
  const siteId = pick(broker.siteId, fallback?.broker.siteId, 128, "사이트 ID");
  if (!ID_PATTERN.test(siteId)) {
    if (fallback) return structuredClone(fallback);
    throw new SettingsError(
      "사이트 ID는 영문, 숫자, . _ - 만 사용할 수 있습니다.",
    );
  }
  const clientId = pick(
    broker.clientId,
    fallback?.broker.clientId,
    128,
    "클라이언트 ID",
  );
  if (clientId && !ID_PATTERN.test(clientId))
    throw new SettingsError("클라이언트 ID 형식이 올바르지 않습니다.");
  const stale =
    typeof input.heartbeatStaleMs === "number" &&
    Number.isInteger(input.heartbeatStaleMs)
      ? input.heartbeatStaleMs
      : fallback?.heartbeatStaleMs;
  if (stale === undefined || stale < 3000 || stale > 300000)
    throw new SettingsError(
      "하트비트 만료 시간은 3000~300000ms 사이여야 합니다.",
    );
  const adbPath = pick(input.adbPath, fallback?.adbPath, 1024, "ADB 경로");
  if (adbPath && !isAdbExecutable(adbPath)) {
    if (fallback) return { ...structuredClone(fallback), adbPath: "" };
    throw new SettingsError(
      "ADB 경로는 존재하는 adb 실행 파일의 절대 경로여야 합니다.",
    );
  }
  return {
    version: 1,
    broker: {
      url,
      siteId,
      username: pick(
        broker.username,
        fallback?.broker.username,
        256,
        "사용자 이름",
      ),
      clientId,
    },
    adbPath,
    heartbeatStaleMs: stale,
  };
}

function isAdbExecutable(value: string): boolean {
  return (
    path.isAbsolute(value) &&
    /^adb(\.exe)?$/i.test(path.basename(value)) &&
    existsSync(value)
  );
}
