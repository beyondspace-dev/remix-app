import { Capacitor, registerPlugin } from "@capacitor/core";
import { RemixCore } from "@remixapp/core";
import type {
  RemixDevicePolicyState,
  RemixHostInfo,
  RemixProjectConfiguration,
  RemixProjectConfigurationReady,
} from "@remixapp/core";
import type { RemixProjectManifest } from "@remixapp/sdk";

import { createAdminKeyHandler } from "./admin-keys.js";
import { createHostUi, type HostUi } from "./host-ui.js";
import { RemixProjectRuntime } from "../project/runtime.js";
import { ProjectConfigurationRequiredError } from "../project/manifest.js";
import type { RemixProjectStartResult } from "../project/types.js";
import {
  nativeFileUrlToWebViewUrl,
  resolveProjectSource,
  type ProjectSource,
} from "../project/source.js";
import { createFlowPanel, createHostPanelContext } from "@remixapp/runtime";

const RemixPermissions = registerPlugin<{
  prepareStartupPermissions(): Promise<void>;
}>("RemixPermissions");

declare global {
  interface Window {
    reset: () => void;
  }
}

export function createHostApp(root: HTMLElement): void {
  const ui = createHostUi(root, { onProjectShown: () => runtime.focus() });
  if (import.meta.env.DEV) installDevHostGlobal(ui);
  const panelActions = {
    setStatus: (message: string, failed = false) => {
      ui.hostErrorInfo.textContent = failed ? message : "";
      if (!failed) ui.hostStatus.textContent = message;
    },
  };
  const hostProjectPanel = createHostPanelContext({
    ...panelActions,
    statusRoot: ui.projectPanelStatus,
    buttonRoot: ui.projectPanelButtons,
  });
  const handleHostKey = createAdminKeyHandler(ui);
  const runtime = new RemixProjectRuntime(ui.projectContainer, {
    onKey: () => ui.isAdminVisible(),
    hostPanel: hostProjectPanel,
    onFlows: createFlowPanel(ui.projectFlows, panelActions),
  });
  let managing = false;
  async function control(type: string, args: Record<string, unknown> = {}) {
    if (managing || runtime.transitioning || ui.projectImportButton.disabled)
      throw Error("Host busy");
    managing = true;
    ui.projectImportButton.disabled = true;
    ui.hostErrorInfo.textContent = "";
    try {
      if (type === "project.reset" && runtime.active) await runtime.reset();
      else {
        const project = await RemixCore.getActiveProject();
        if (!project.url) throw Error("No project installed");
        if (type === "project.rollback") {
          if (!(await RemixCore.projectSlot({ operation: "status" })).available)
            throw Error("No previous project");
          await runtime.stop();
          if (
            !(await RemixCore.projectSlot({ operation: "rollback" })).restored
          )
            throw Error("Restore failed");
        } else if (type === "project.constants.set") {
          if (
            typeof args.projectId !== "string" ||
            typeof args.revision !== "number" ||
            !args.overrides ||
            typeof args.overrides !== "object" ||
            Array.isArray(args.overrides)
          )
            throw Error("Invalid settings");
          await RemixCore.setActiveProjectConstants({
            projectId: args.projectId,
            revision: args.revision,
            preserveSensitive: true,
            overrides: args.overrides as Record<string, string>,
          });
        }
        const source = {
          url: nativeFileUrlToWebViewUrl(project.url),
          label: "설치된 프로젝트",
        };
        const result = await runtime.start(source.url);
        await renderHostInfo(ui, runtime, result, source);
        if (result.rollbackReason) throw Error(result.rollbackReason);
      }
      ui.hostStatus.textContent = "실행 중";
      ui.showProjectPage();
    } catch (error) {
      ui.hostErrorInfo.textContent =
        error instanceof Error ? error.message : String(error);
      ui.hostStatus.textContent = "작업 실패";
      if (!runtime.active) ui.showAdminPage();
      throw error;
    } finally {
      ui.resetButton.disabled = !runtime.active;
      ui.projectImportButton.disabled = false;
      managing = false;
    }
  }
  window.reset = () => void control("project.reset").catch(console.error);
  ui.retryButton.onclick = () =>
    void control("project.reload").catch(console.error);
  ui.rollbackButton.onclick = () => {
    if (confirm("이전 프로젝트로 되돌릴까요?"))
      void control("project.rollback").catch(console.error);
  };
  void RemixCore.projectSlot({ operation: "status" }).then(
    (s) => (ui.rollbackButton.disabled = !s.available),
  );
  void RemixCore.addListener("managementCommand", async (command) => {
    const { id, type, channel, args } = command;
    try {
      if (Date.now() >= command.issuedAt + command.expiresIn)
        throw Error("Command expired");
      const result =
        channel === "host" && type.startsWith("project.")
          ? await control(type, args)
          : await runtime.command(command);
      await RemixCore.managementComplete({ id, result });
    } catch (error) {
      await RemixCore.managementComplete({ id, error: String(error) });
    }
  });

  let activeInstallPath: string | undefined;

  const installRequestedProject = async (
    path: string,
    label: string,
  ): Promise<void> => {
    if (activeInstallPath || managing || runtime.transitioning) {
      return;
    }

    activeInstallPath = path;
    try {
      await installProjectFromPath(ui, runtime, path, { label });
    } finally {
      activeInstallPath = undefined;
    }
  };

  if (Capacitor.isNativePlatform()) {
    void RemixCore.addListener("device:key", handleHostKey);
    void RemixCore.addListener("projectInstallRequested", (event) => {
      void installRequestedProject(event.path, "배포한 패키지");
    });
    void RemixCore.addListener("project:lifecycle", () => {
      void consumeLaunchInstall(ui, installRequestedProject);
    });
  }

  ui.projectImportButton.addEventListener("click", () => {
    void importProject(ui, runtime);
  });

  ui.hostExitButton.addEventListener("click", () => {
    void exitApp(ui, runtime);
  });

  ui.resetButton.onclick = window.reset;

  void startInitialProject(ui, runtime);
}

async function consumeLaunchInstall(
  ui: HostUi,
  install: (path: string, label: string) => Promise<void>,
): Promise<void> {
  try {
    const launchInstall = await RemixCore.consumeLaunchProjectInstall();

    if (launchInstall.path) {
      await install(launchInstall.path, "실행할 때 설치한 패키지");
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    ui.hostStatus.textContent = "설치 실패";
    ui.hostErrorInfo.textContent = message;
    console.error(error);
  }
}

interface RemixAppHostDevGlobal {
  toggleAdmin(): void;
}

function installDevHostGlobal(ui: HostUi): void {
  if (import.meta.env.DEV) {
    const target = globalThis as typeof globalThis & {
      remixAppHost?: RemixAppHostDevGlobal;
    };

    target.remixAppHost = {
      toggleAdmin: ui.toggleAdminPage,
    };
  }
}

function shouldShowAdminOnStart(): boolean {
  const value = new URLSearchParams(window.location.search).get("admin");
  return value === "1" || value === "true";
}

async function startInitialProject(
  ui: HostUi,
  runtime: RemixProjectRuntime,
): Promise<void> {
  let source: ProjectSource | undefined;
  try {
    if (Capacitor.isNativePlatform()) {
      await RemixPermissions.prepareStartupPermissions().catch((error) => {
        console.warn("Startup permission request failed", error);
      });
    }

    source = await resolveProjectSource();

    if (!source) {
      await RemixCore.setProjectRuntimeState({
        mounted: false,
        status: "empty",
      });
      ui.hostStatus.textContent = "설치된 프로젝트가 없습니다";
      await renderDeviceInfo(ui);
      await importProject(ui, runtime, {
        showAdminAfterMount: shouldShowAdminOnStart(),
        showAdminOnCancel: true,
        showAdminOnFailure: true,
      });
      return;
    }

    const result = await runtime.start(source.url);
    ui.hostStatus.textContent = "실행 중";
    await renderHostInfo(ui, runtime, result, source);

    if (shouldShowAdminOnStart()) {
      ui.showAdminPage();
    }
  } catch (error) {
    if (error instanceof ProjectConfigurationRequiredError && source) {
      await showConfigurationRequired(ui, runtime, source, error.configuration);
      return;
    }
    await renderDeviceInfo(ui, source?.url, { name: "불러오기 실패" });
    const message = error instanceof Error ? error.message : String(error);
    ui.hostStatus.textContent = "실행 실패";
    ui.hostErrorInfo.textContent = message;
    ui.showAdminPage();
    console.error(error);
  }
}

interface ImportProjectOptions {
  showAdminAfterMount?: boolean;
  showAdminOnCancel?: boolean;
  showAdminOnFailure?: boolean;
}

async function importProject(
  ui: HostUi,
  runtime: RemixProjectRuntime,
  options: ImportProjectOptions = {},
): Promise<void> {
  ui.projectImportButton.disabled = true;
  const previousStatus = ui.hostStatus.textContent;
  ui.hostStatus.textContent = "프로젝트를 선택하는 중";
  let pickedPath: string | undefined;

  try {
    const picked = await RemixCore.pickProjectPackage();

    if (picked.canceled || !picked.path) {
      ui.hostStatus.textContent = previousStatus;
      if (options.showAdminOnCancel) {
        ui.showAdminPage();
      }
      return;
    }

    pickedPath = picked.path;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    ui.hostStatus.textContent = "가져오기 실패";
    ui.hostErrorInfo.textContent = message;
    if (options.showAdminOnFailure) {
      ui.showAdminPage();
    }
    console.error(error);
  } finally {
    ui.projectImportButton.disabled = false;
  }

  if (pickedPath) {
    await installProjectFromPath(ui, runtime, pickedPath, {
      ...options,
      label: "가져온 패키지",
    });
  }
}

interface InstallProjectFromPathOptions extends ImportProjectOptions {
  label: string;
}

async function installProjectFromPath(
  ui: HostUi,
  runtime: RemixProjectRuntime,
  path: string,
  options: InstallProjectFromPathOptions,
): Promise<void> {
  ui.projectImportButton.disabled = true;
  ui.hostStatus.textContent = "프로젝트를 설치하는 중";

  let source: ProjectSource | undefined;
  try {
    const installed = await RemixCore.installProjectPackage({ path });

    ui.hostStatus.textContent = "프로젝트를 불러오는 중";
    const projectUrl = nativeFileUrlToWebViewUrl(installed.url);
    source = { label: options.label, url: projectUrl };
    const result = await runtime.start(projectUrl);
    ui.hostStatus.textContent = "실행 중";
    await renderHostInfo(ui, runtime, result, source);
    if (options.showAdminAfterMount) {
      ui.showAdminPage();
    } else {
      ui.showProjectPage();
    }
  } catch (error) {
    if (error instanceof ProjectConfigurationRequiredError && source) {
      await showConfigurationRequired(ui, runtime, source, error.configuration);
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    if (source && !runtime.active)
      await renderDeviceInfo(ui, source.url, { name: "불러오기 실패" });
    ui.hostStatus.textContent = "설치 실패";
    ui.hostErrorInfo.textContent = message;
    if (options.showAdminOnFailure) {
      ui.showAdminPage();
    }
    console.error(error);
  } finally {
    ui.projectImportButton.disabled = false;
  }
}

async function exitApp(
  ui: HostUi,
  runtime: RemixProjectRuntime,
): Promise<void> {
  ui.hostExitButton.disabled = true;
  ui.hostStatus.textContent = "앱을 종료하는 중";

  try {
    await runtime.stop();

    if (Capacitor.isNativePlatform()) {
      await RemixCore.exitApp();
      return;
    }

    window.close();
    ui.hostStatus.textContent = "종료를 요청했습니다";
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    ui.hostStatus.textContent = "종료 실패";
    ui.hostErrorInfo.textContent = message;
    ui.hostExitButton.disabled = false;
    console.error(error);
  }
}

type InfoRow = [label: string, value: string];

function renderInfo(root: HTMLElement, rows: InfoRow[]): void {
  root.replaceChildren(
    ...rows.flatMap(([label, value]) => {
      const term = document.createElement("dt");
      const description = document.createElement("dd");
      term.textContent = label;
      description.textContent = value;
      return [term, description];
    }),
  );
}

async function renderDeviceInfo(
  ui: HostUi,
  source?: string,
  project?: { name: string; version?: string },
): Promise<void> {
  const [policy, host] = await Promise.all([
    getDevicePolicyState().catch(() => undefined),
    RemixCore.getHostInfo().catch((): RemixHostInfo => ({})),
  ]);

  const empty = !project;
  ui.resetButton.hidden = ui.retryButton.hidden = empty;
  ui.projectImportButton.classList.toggle("primary", empty);
  (empty ? ui.mainActions : ui.installActions).prepend(ui.projectImportButton);
  ui.installDetails.hidden = !source;
  ui.installPath.textContent = source ?? "";
  ui.policyDetails.hidden = true;
  renderInfo(ui.hostInfo, [
    [
      "프로젝트",
      project
        ? [project.name, project.version].filter(Boolean).join(" ")
        : "설치 안 됨",
    ],
    ["Host", host.hostVersion ?? "알 수 없음"],
    ["WebView", describeWebView(host)],
    ...(policy ? describeDevicePolicy(policy) : []),
  ]);
}

async function renderHostInfo(
  ui: HostUi,
  runtime: RemixProjectRuntime,
  result: RemixProjectStartResult,
  source: ProjectSource,
): Promise<void> {
  ui.projectTitle.textContent = result.manifest.name;
  await renderDeviceInfo(ui, `${source.label} (${result.baseUrl})`, {
    name: result.manifest.name,
    version: result.manifest.version,
  });
  renderInfo(ui.hostPolicyInfo, describePolicy(result.manifest));
  ui.policyDetails.hidden = !ui.hostPolicyInfo.childElementCount;
  ui.hostErrorInfo.textContent = result.rollbackReason ?? "";
  if (result.rollbackReason)
    ui.hostStatus.textContent = "이전 프로젝트로 복원했습니다";
  ui.rollbackButton.disabled = !(
    await RemixCore.projectSlot({ operation: "status" })
  ).available;
  ui.resetButton.disabled = false;
  renderConstantsEditor(ui, runtime, source, result.configuration);
}

async function showConfigurationRequired(
  ui: HostUi,
  runtime: RemixProjectRuntime,
  source: ProjectSource,
  configuration: RemixProjectConfiguration,
): Promise<void> {
  const missing =
    configuration.status === "needsConfiguration"
      ? configuration.missing.join(", ")
      : "";
  ui.projectTitle.textContent = configuration.project;
  ui.hostStatus.textContent = "상수를 입력해야 실행할 수 있습니다";
  await renderDeviceInfo(ui, `${source.label} (${source.url})`, {
    name: configuration.project,
  });
  ui.hostPolicyInfo.replaceChildren();
  ui.hostErrorInfo.textContent = `입력하지 않은 상수: ${missing}`;
  ui.resetButton.disabled = true;
  renderConstantsEditor(ui, runtime, source, configuration);
  ui.showAdminPage();
}

function renderConstantsEditor(
  ui: HostUi,
  runtime: RemixProjectRuntime,
  source: ProjectSource,
  configuration: RemixProjectConfiguration,
): void {
  ui.projectConstantsSection.hidden = configuration.constants.length === 0;
  ui.projectConstantsSaveButton.classList.toggle(
    "primary",
    configuration.status === "needsConfiguration",
  );
  ui.projectConstantsFields.replaceChildren();
  ui.projectConstantsError.textContent = "";

  for (const constant of configuration.constants) {
    const label = document.createElement("label");
    label.className = "field";
    const title = document.createElement("span");
    const meta = constant.metadata as
      import("@remixapp/sdk").RemixConstantDefinition | undefined;
    title.textContent = [meta?.group, meta?.label ?? constant.id]
      .filter(Boolean)
      .join(" · ");
    if (meta?.description) {
      const description = document.createElement("small");
      description.textContent = meta.description;
      title.append(description);
    }
    const detail = document.createElement("small");
    detail.textContent = meta?.sensitive
      ? "보호된 값"
      : constant.hasDefault
        ? `기본값: ${constant.default || "없음"}`
        : constant.required
          ? "필수"
          : "선택";
    title.append(detail);

    const input =
      !meta?.sensitive && (meta?.type === "select" || meta?.type === "boolean")
        ? document.createElement("select")
        : document.createElement("input");
    if (input instanceof HTMLSelectElement) {
      input.add(new Option("—", ""));
      for (const item of meta?.type === "boolean"
        ? ["true", "false"]
        : (meta?.options ?? [])) {
        input.add(
          typeof item === "string"
            ? new Option(item, item)
            : new Option(item.label ?? item.value, item.value),
        );
      }
    } else {
      input.type = meta?.sensitive
        ? "password"
        : meta?.type === "number"
          ? "number"
          : "text";
      input.placeholder = meta?.placeholder ?? "";
      input.autocomplete = "off";
      input.step = "any";
      if (meta?.pattern) input.pattern = meta.pattern;
      if (meta?.min !== undefined) input.min = String(meta.min);
      if (meta?.max !== undefined) input.max = String(meta.max);
    }
    input.required = constant.required && meta?.allowEmpty === false;
    input.name = constant.id;
    input.value = constant.value ?? "";
    input.dataset.constantId = constant.id;
    input.addEventListener("input", () => delete input.dataset.useDefault);
    label.append(title, input);
    ui.projectConstantsFields.append(label);
  }

  ui.projectConstantsResetButton.onclick = () => {
    for (const constant of configuration.constants) {
      const input = findConstantInput(ui, constant.id);
      input.value = constant.default ?? "";
      input.dataset.useDefault = "true";
    }
    ui.projectConstantsError.textContent = "";
  };

  ui.projectConstantsForm.onsubmit = (event) => {
    event.preventDefault();
    void saveConstantsAndRestart(ui, runtime, source, configuration);
  };
}

async function saveConstantsAndRestart(
  ui: HostUi,
  runtime: RemixProjectRuntime,
  source: ProjectSource,
  configuration: RemixProjectConfiguration,
): Promise<void> {
  ui.projectConstantsSaveButton.disabled = true;
  ui.projectConstantsResetButton.disabled = true;
  ui.projectImportButton.disabled = true;
  ui.projectConstantsError.textContent = "";
  ui.hostStatus.textContent = "상수를 저장하는 중";

  let saved: RemixProjectConfigurationReady | undefined;
  try {
    const overrides: Record<string, string> = {};
    for (const constant of configuration.constants) {
      const input = findConstantInput(ui, constant.id);
      if (input.dataset.useDefault === "true") continue;
      if (constant.hasDefault && input.value === constant.default) continue;
      if (
        !constant.hasDefault &&
        !constant.required &&
        !constant.hasOverride &&
        input.value === ""
      ) {
        continue;
      }
      overrides[constant.id] = input.value;
    }

    saved = await RemixCore.setActiveProjectConstants({
      projectId: configuration.projectId,
      revision: configuration.revision,
      overrides,
    });
    const result = await runtime.start(source.url);
    await renderHostInfo(ui, runtime, result, source);
    ui.hostStatus.textContent = "실행 중";
    ui.showProjectPage();
  } catch (error) {
    if (saved) {
      renderConstantsEditor(ui, runtime, source, saved);
    }
    const message = error instanceof Error ? error.message : String(error);
    ui.projectConstantsError.textContent = message;
    ui.hostStatus.textContent = "상수 저장 실패";
    console.error(error);
  } finally {
    ui.projectConstantsSaveButton.disabled = false;
    ui.projectConstantsResetButton.disabled = false;
    ui.projectImportButton.disabled = false;
  }
}

function findConstantInput(
  ui: HostUi,
  id: string,
): HTMLInputElement | HTMLSelectElement {
  const input = Array.from(
    ui.projectConstantsFields.querySelectorAll<
      HTMLInputElement | HTMLSelectElement
    >("[data-constant-id]"),
  ).find((candidate) => candidate.dataset.constantId === id);
  if (!input) throw new Error(`Missing constant input: ${id}`);
  return input;
}

async function getDevicePolicyState(): Promise<
  RemixDevicePolicyState | undefined
> {
  if (!Capacitor.isNativePlatform()) {
    return undefined;
  }

  return RemixCore.getDevicePolicyState();
}

function describeWebView(host: RemixHostInfo): string {
  const version =
    host.webViewVersion ??
    /Chrome\/([\d.]+)/.exec(navigator.userAgent)?.[1] ??
    "알 수 없음";
  return host.webViewPackage ? `${version} (${host.webViewPackage})` : version;
}

function describeDevicePolicy(state: RemixDevicePolicyState): InfoRow[] {
  return [
    ["Device Owner", state.deviceOwner ? "등록됨" : "등록 안 됨"],
    ["기기 관리자", state.adminActive ? "활성" : "비활성"],
    [
      "키오스크",
      state.lockTaskActive
        ? "실행 중"
        : state.lockTaskPermitted
          ? "꺼짐"
          : "허용 안 됨",
    ],
  ];
}

function describePolicy(manifest: RemixProjectManifest): InfoRow[] {
  const { screen, input } = manifest;
  return [
    ["키오스크", onOff(manifest.kiosk)],
    ["화면 켜짐 유지", onOff(screen?.keepOn)],
    ["자동 밝기", onOff(screen?.autoBrightness)],
    [
      "화면 꺼짐 시간",
      screen?.timeout ? `${screen.timeout / 1000}초` : "기기 설정",
    ],
    ["전체 화면", onOff(screen?.immersive)],
    ["시스템 표시줄 숨김", onOff(screen?.hideSystemBars)],
    ["쓸어도 표시줄 숨김", onOff(screen?.blockSystemBars ?? true)],
    ["키보드가 열릴 때", screen?.keyboard?.adjust ?? "resize"],
    ["키보드 상태", screen?.keyboard?.state ?? "unspecified"],
    ["뒤로 버튼 받기", onOff(input?.captureBack)],
    ["받는 버튼", input?.capturedKeys?.join(", ") || "없음"],
  ];
}

function onOff(value = false): string {
  return value ? "켜짐" : "꺼짐";
}
