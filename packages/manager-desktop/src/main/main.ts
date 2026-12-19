import { DatabaseSync } from "node:sqlite";
import {
  app,
  Menu,
  nativeImage,
  Tray,
  BrowserWindow,
  dialog,
  ipcMain,
  session,
  shell,
  type IpcMainInvokeEvent,
} from "electron";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { UsbLinks } from "@remixapp/manager/usb";

import {
  commandTopic,
  COMMAND_TYPE_PATTERN,
  ID_PATTERN,
  INVOKE_CHANNELS,
  isRecord,
  SERIAL_PATTERN,
  type CommandRequest,
  type CommandTarget,
  type ManagerEvents,
  type OperationResult,
  type ProvisionRequest,
} from "../shared/protocol";
import { AdbService, message } from "./adb";
import { BrokerService } from "./broker";
import { SettingsStore, role } from "./settings";

const DEV_URL = app.isPackaged
  ? undefined
  : process.env.MANAGER_DESKTOP_DEV_URL;
const RENDERER_URL =
  DEV_URL ?? pathToFileURL(path.join(__dirname, "renderer", "index.html")).href;

const settings = new SettingsStore();
const iconPath = path.join(__dirname, "renderer", "icon.png");
const broker = new BrokerService();
const adb = new AdbService(() => settings.data.adbPath);
const usb = new UsbLinks(broker);
let mainWindow: BrowserWindow | undefined;
let tray: Tray | undefined;
let quitting = false;
let database: DatabaseSync | undefined;
function showManager() {
  if (!mainWindow) return;
  mainWindow.show();
  mainWindow.restore();
  mainWindow.focus();
}

if (!app.requestSingleInstanceLock()) app.exit(0);

app.on("second-instance", () => {
  if (!mainWindow) return;
  mainWindow.show();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

app.on("web-contents-created", (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event) => event.preventDefault());
  contents.on("will-redirect", (event) => event.preventDefault());
  contents.on("will-attach-webview", (event) => event.preventDefault());
});

app.whenReady().then(async () => {
  session.defaultSession.setPermissionRequestHandler(
    (_contents, _permission, callback) => callback(false),
  );
  session.defaultSession.setPermissionCheckHandler(() => false);
  const hasSettings = settings.load();
  broker.siteId = settings.data.broker.siteId;
  try {
    database = new DatabaseSync(
      path.join(app.getPath("userData"), "events.sqlite"),
    );
    database.exec(
      "CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY, site TEXT, at INTEGER, deviceId TEXT, kind TEXT, message TEXT)",
    );
  } catch (error) {
    console.warn("History storage unavailable", error);
  }
  registerIpc();
  createMenu();
  createWindow();
  broker.on("state", (snapshot) => emit("state", snapshot));
  broker.on("logs", (entries) => {
    emit("logs", entries);
    if (!database) return;
    try {
      const insert = database.prepare(
        "INSERT INTO events(site,at,deviceId,kind,message) VALUES(?,?,?,?,?)",
      );
      database.exec("BEGIN");
      for (const e of entries)
        insert.run(
          settings.data.broker.siteId,
          e.at,
          e.deviceId,
          e.kind,
          e.message.slice(0, 512),
        );
      database.exec(
        "DELETE FROM events WHERE seq <= (SELECT max(seq)-10000 FROM events); COMMIT",
      );
    } catch (error) {
      try {
        database.exec("ROLLBACK");
      } catch {}
      console.warn("Could not store log", error);
    }
  });
  const icon = nativeImage.createFromPath(iconPath);
  tray = new Tray(icon.resize({ width: 32, height: 32 }));
  tray.setToolTip("remixApp Manager");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "매니저 열기", click: showManager },
      { label: "종료", click: () => app.quit() },
    ]),
  );
  tray.on("click", showManager);
  adb.on("status", (status) => {
    emit("adb", status);
    usb.update(status.devices);
  });
  adb.on("job", (job) => emit("adb-job", job));
  if (role === "admin") adb.start();
  if (hasSettings) connectBroker();
});

app.on("window-all-closed", () => app.quit());

app.on("before-quit", () => {
  quitting = true;
  tray?.destroy();
  database?.close();
  database = undefined;
  broker.disconnect();
  adb.stop();
  usb.stop();
});

function createMenu(): void {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: "보기",
        submenu: [
          { role: "resetZoom" },
          { role: "zoomIn" },
          { role: "zoomIn", accelerator: "CmdOrCtrl+=", visible: false },
          { role: "zoomOut" },
          ...(app.isPackaged
            ? []
            : [
                { role: "reload" as const },
                { role: "toggleDevTools" as const },
              ]),
        ],
      },
    ]),
  );
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1056,
    height: 744,
    minWidth: 860,
    minHeight: 600,
    show: false,
    title: "RemixApp 매니저",
    icon: iconPath,
    backgroundColor: "#1a1816",
    titleBarStyle: "hidden",
    titleBarOverlay: {
      color: "#1a1816",
      symbolColor: "#f6f1ed",
      height: 53,
    },
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.on("close", (e) => {
    if (
      !quitting &&
      tray &&
      broker.snapshot().broker.state !== "disconnected"
    ) {
      e.preventDefault();
      mainWindow?.hide();
    }
  });
  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.on("closed", () => {
    mainWindow = undefined;
  });
  void mainWindow.loadURL(RENDERER_URL);
}

function emit<K extends keyof ManagerEvents>(
  channel: K,
  payload: ManagerEvents[K],
): void {
  if (mainWindow && !mainWindow.isDestroyed())
    mainWindow.webContents.send(channel, payload);
}

function isTrusted(event: IpcMainInvokeEvent): boolean {
  if (!mainWindow || event.sender !== mainWindow.webContents) return false;
  const url = event.senderFrame?.url;
  if (!url) return false;
  if (DEV_URL) return new URL(url).origin === new URL(DEV_URL).origin;
  return url.split("#")[0] === RENDERER_URL;
}

function handle(
  channel: string,
  handler: (...args: unknown[]) => unknown,
): void {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrusted(event)) throw new Error("신뢰할 수 없는 요청입니다.");
    const privileged: string[] = [
      INVOKE_CHANNELS.hostReleases,
      INVOKE_CHANNELS.pickAdb,
      INVOKE_CHANNELS.openPlatformTools,
      INVOKE_CHANNELS.inspectAdbDevice,
      INVOKE_CHANNELS.installHost,
      INVOKE_CHANNELS.deployPackage,
      INVOKE_CHANNELS.provision,
      INVOKE_CHANNELS.saveSettings,
    ];
    if (role !== "admin" && privileged.includes(channel))
      throw new Error("관리자 전용 기능입니다.");
    return handler(...args);
  });
}

async function operation(
  task: () => Promise<unknown> | unknown,
): Promise<OperationResult> {
  try {
    await task();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: message(error) };
  }
}

function connectBroker(): OperationResult {
  const data = settings.data;
  const password = settings.password();
  if (data.passwordEnc && password === undefined) {
    return {
      ok: false,
      error:
        "저장된 비밀번호를 복호화할 수 없습니다. 설정에서 다시 입력하세요.",
    };
  }
  broker.connect({
    ...data.broker,
    password,
    heartbeatStaleMs: data.heartbeatStaleMs,
  });
  return { ok: true };
}

function registerIpc(): void {
  handle(
    INVOKE_CHANNELS.getLogs,
    () =>
      database
        ?.prepare(
          "SELECT -seq AS seq,at,deviceId,kind,message FROM events WHERE site=? ORDER BY events.seq DESC LIMIT 1000",
        )
        .all(settings.data.broker.siteId) ?? [],
  );
  handle(INVOKE_CHANNELS.getSettings, () => settings.toPublic());
  handle(INVOKE_CHANNELS.saveSettings, (input) => {
    const previousAdb = settings.data.adbPath;
    const previous = settings.data;
    const result = settings.save(input);
    if (
      previous.heartbeatStaleMs !== settings.data.heartbeatStaleMs ||
      previous.passwordEnc !== settings.data.passwordEnc ||
      JSON.stringify(previous.broker) !== JSON.stringify(settings.data.broker)
    ) {
      const connected = broker.snapshot().broker.state !== "disconnected";
      broker.disconnect();
      broker.siteId = settings.data.broker.siteId;
      if (connected) {
        const outcome = connectBroker();
        if (!outcome.ok) throw Error(outcome.error);
      }
    }
    if (settings.data.adbPath !== previousAdb) adb.restart();
    return result;
  });
  handle(INVOKE_CHANNELS.connect, () => connectBroker());
  handle(INVOKE_CHANNELS.disconnect, () => {
    broker.disconnect();
    return { ok: true };
  });
  handle(INVOKE_CHANNELS.getSnapshot, () => broker.snapshot());
  handle(INVOKE_CHANNELS.sendCommand, (request) => {
    const cmd = parseCommandRequest(request);
    if (
      role === "viewer" ||
      (role !== "admin" && commandTopic(cmd.channel, cmd.type) === "admin")
    ) {
      throw new Error("이 계정에서는 실행할 수 없는 명령입니다.");
    }
    return broker.send(cmd);
  });
  handle(INVOKE_CHANNELS.exportReport, () => operation(exportReport));
  handle(INVOKE_CHANNELS.openPlatformTools, () =>
    shell.openExternal(
      "https://developer.android.com/tools/releases/platform-tools#downloads",
    ),
  );
  handle(INVOKE_CHANNELS.hostReleases, async () => {
    const response = await fetch(
      "https://api.github.com/repos/beyondspace-dev/remix-app/releases?per_page=50",
      {
        signal: AbortSignal.timeout(12000),
        headers: { "User-Agent": "remixApp-Manager" },
      },
    );
    if (!response.ok) throw Error(`GitHub 응답 오류 (${response.status})`);
    const releases: unknown = await response.json();
    if (!Array.isArray(releases))
      throw Error("릴리스 응답을 읽을 수 없습니다.");
    return releases.flatMap((release: unknown) => {
      if (
        !isRecord(release) ||
        release.draft ||
        release.prerelease ||
        typeof release.tag_name !== "string" ||
        !/^v\d+\.\d+\.\d+$/.test(release.tag_name) ||
        !Array.isArray(release.assets)
      )
        return [];
      const version = release.tag_name.slice(1);
      const name = `remixapp-host-${version}.apk`;
      const asset = release.assets.find(
        (file: unknown) => isRecord(file) && file.name === name,
      );
      if (
        !isRecord(asset) ||
        typeof asset.digest !== "string" ||
        !/^sha256:[0-9a-f]{64}$/.test(asset.digest) ||
        !release.assets.some(
          (file: unknown) =>
            isRecord(file) &&
            file.name === `remixapp-device-owner-${version}.json`,
        )
      )
        return [];
      const url = `https://github.com/beyondspace-dev/remix-app/releases/download/v${version}/${name}`;
      if (asset.browser_download_url !== url) return [];
      return [
        {
          version,
          url,
          checksum: Buffer.from(asset.digest.slice(7), "hex").toString(
            "base64url",
          ),
        },
      ];
    });
  });
  handle(INVOKE_CHANNELS.pickAdb, async () => {
    const file = await pickFile("Android Platform-Tools · adb.exe", ["exe"]);
    if (!file) return undefined;
    if (path.basename(file).toLowerCase() !== "adb.exe")
      throw Error("platform-tools 폴더에서 adb.exe를 선택하세요.");
    return file;
  });
  handle(INVOKE_CHANNELS.getAdbStatus, () => adb.status);
  handle(INVOKE_CHANNELS.inspectAdbDevice, (serial) =>
    adb.inspect(parseSerial(serial)),
  );
  handle(INVOKE_CHANNELS.provision, (request) =>
    operation(() => provision(parseProvisionRequest(request))),
  );
  handle(INVOKE_CHANNELS.installHost, (serial, setDeviceOwner) =>
    operation(async () => {
      const target = parseSerial(serial);
      let bundled = false;
      if (app.isPackaged) {
        const { response } = await dialog.showMessageBox(mainWindow!, {
          type: "question",
          message: `${target}에 설치할 Host를 선택하세요.`,
          buttons: [
            `포함된 Host ${app.getVersion()} 설치`,
            "다른 APK 선택",
            "취소",
          ],
          defaultId: 0,
          cancelId: 2,
        });
        if (response === 2) throw Error("설치를 취소했습니다.");
        bundled = response === 0;
      }
      const apk = bundled
        ? path.join(process.resourcesPath, "host.apk")
        : await pickFile("Android Host APK", ["apk"]);
      if (!apk) throw Error("설치를 취소했습니다.");
      await adb.installHost(target, apk, setDeviceOwner === true);
    }),
  );
  handle(INVOKE_CHANNELS.deployPackage, (serial) =>
    operation(async () => {
      const targets = Array.from(
        new Set((Array.isArray(serial) ? serial : [serial]).map(parseSerial)),
      );
      if (!targets.length || targets.length > 100)
        throw Error("배포할 장치를 선택하세요.");
      const file = await pickFile("RemixApp 프로젝트 패키지", ["remixprj"]);
      if (!file) throw Error("배포를 취소했습니다.");
      const failed: string[] = [];
      for (let i = 0; i < targets.length; i += 4) {
        await Promise.all(
          targets.slice(i, i + 4).map(async (target) => {
            try {
              await adb.deploy(target, file);
            } catch {
              failed.push(target);
            }
          }),
        );
      }
      if (failed.length) throw Error("배포 실패 장치 " + failed.join(", "));
    }),
  );
}

async function pickFile(
  name: string,
  extensions: string[],
): Promise<string | undefined> {
  if (!mainWindow) return undefined;
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ["openFile"],
    filters: [{ name, extensions }],
  });
  return result.canceled ? undefined : result.filePaths[0];
}

async function provision(request: ProvisionRequest): Promise<void> {
  const data = settings.data;
  const password = request.password;
  if (request.username && request.username === data.broker.username)
    throw new Error("장치 전용 계정을 사용하세요.");
  await adb.provision(request.serial, {
    siteId: data.broker.siteId,
    deviceId: request.deviceId,
    groupId: request.groupId,
    deviceName: request.deviceName,
    broker: data.broker.url,
    username: request.username,
    password,
  });
}

async function exportReport(): Promise<void> {
  if (!mainWindow) return;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const result = await dialog.showSaveDialog(mainWindow, {
    defaultPath: `remixapp-report-${stamp}.json`,
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (result.canceled || !result.filePath) return;
  const snapshot = broker.snapshot();
  const report = {
    exportedAt: new Date().toISOString(),
    siteId: snapshot.siteId,
    broker: snapshot.broker.state,
    devices: snapshot.devices.map(
      ({
        deviceId,
        serial,
        online,
        readiness,
        device,
        runtime,
        lastHeartbeatAt,
      }) => ({
        deviceId,
        serial,
        online,
        readiness,
        lastHeartbeatAt,
        device,
        runtime,
      }),
    ),
    events: database
      ?.prepare(
        "SELECT at,deviceId,kind,message FROM events WHERE site=? ORDER BY seq DESC LIMIT 1000",
      )
      .all(snapshot.siteId),
    commands: snapshot.history.map(({ args, result, ...summary }) => summary),
  };
  await writeFile(result.filePath, JSON.stringify(report, null, 2), "utf8");
}

function parseSerial(value: unknown): string {
  if (typeof value !== "string" || !SERIAL_PATTERN.test(value))
    throw new Error("ADB 시리얼 형식이 올바르지 않습니다.");
  return value;
}

function parseCommandRequest(value: unknown): CommandRequest {
  if (!isRecord(value)) throw new Error("명령 요청 형식이 올바르지 않습니다.");
  const { channel, type, args, target } = value;
  if (channel !== "host" && channel !== "project")
    throw new Error("명령 채널이 올바르지 않습니다.");
  if (typeof type !== "string" || !COMMAND_TYPE_PATTERN.test(type))
    throw new Error("명령 종류가 올바르지 않습니다.");
  if (!isRecord(args) || JSON.stringify(args).length > 256 * 1024)
    throw new Error("명령 인자가 올바르지 않습니다.");
  return { channel, type, args, target: parseTarget(target) };
}

function parseTarget(value: unknown): CommandTarget {
  if (
    isRecord(value) &&
    value.kind === "group" &&
    typeof value.groupId === "string" &&
    value.groupId.length > 0 &&
    value.groupId.length <= 256
  ) {
    return { kind: "group", groupId: value.groupId };
  }
  if (
    isRecord(value) &&
    value.kind === "devices" &&
    Array.isArray(value.deviceIds) &&
    value.deviceIds.length > 0 &&
    value.deviceIds.length <= 1000 &&
    value.deviceIds.every((id) => typeof id === "string" && ID_PATTERN.test(id))
  ) {
    return { kind: "devices", deviceIds: value.deviceIds as string[] };
  }
  throw new Error("명령 대상이 올바르지 않습니다.");
}

function parseProvisionRequest(value: unknown): ProvisionRequest {
  if (!isRecord(value))
    throw new Error("프로비저닝 요청 형식이 올바르지 않습니다.");
  const text = (key: string, max: number, pattern?: RegExp): string => {
    const field = value[key];
    if (
      typeof field !== "string" ||
      field.length > max ||
      (pattern && !pattern.test(field))
    ) {
      throw new Error(`${key} 값이 올바르지 않습니다.`);
    }
    return field;
  };
  const request: ProvisionRequest = {
    serial: parseSerial(value.serial),
    deviceId: text("deviceId", 128, ID_PATTERN),
    groupId: text("groupId", 128, ID_PATTERN),
    deviceName: text("deviceName", 128).trim(),
    username: text("username", 256).trim(),
    password: text("password", 1024),
  };
  if (!request.deviceName) throw new Error("장치 이름을 입력하세요.");
  return request;
}
