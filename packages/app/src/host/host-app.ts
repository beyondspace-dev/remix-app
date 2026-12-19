import { Capacitor, registerPlugin } from "@capacitor/core";
import { RemixCore } from "@remixapp/core";
import type {
  RemixDevicePolicyState,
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
    setError: (message: string) => {
      ui.hostErrorInfo.textContent = message;
    },
    setStatus: (message: string) => {
      ui.hostStatus.textContent = message;
    },
  };
  const hostProjectPanel = createHostPanelContext({
    ...panelActions,
    statusRoot: ui.projectPanelStatus,
    buttonRoot: ui.projectPanelButtons,
    statusTags: ["div", "div"],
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
          label: "active installed project",
        };
        const result = await runtime.start(source.url);
        await renderHostInfo(ui, runtime, result, source);
        if (result.rollbackReason) throw Error(result.rollbackReason);
      }
      ui.hostStatus.textContent = "Project mounted";
      ui.showProjectPage();
    } catch (error) {
      ui.hostErrorInfo.textContent = String(error);
      ui.hostStatus.textContent = "Control failed";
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
    if (confirm("Restore previous project?"))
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
      void installRequestedProject(event.path, "deploy package");
    });
    void RemixCore.addListener("project:lifecycle", () => {
      void consumeLaunchInstall(ui, installRequestedProject);
    });
  }

  //   ui.closeAdminButton.addEventListener("click", () => {
  //     void ui.showProjectPage();
  //   });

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
      await install(launchInstall.path, "launch install");
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    ui.hostStatus.textContent = `Launch install failed: ${message}`;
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
      ui.hostStatus.textContent = "No project installed";
      await importProject(ui, runtime, {
        showAdminAfterMount: shouldShowAdminOnStart(),
        showAdminOnCancel: true,
        showAdminOnFailure: true,
      });
      return;
    }

    const result = await runtime.start(source.url);
    ui.hostStatus.textContent = "Project mounted";
    await renderHostInfo(ui, runtime, result, source);

    if (shouldShowAdminOnStart()) {
      ui.showAdminPage();
    }
  } catch (error) {
    if (error instanceof ProjectConfigurationRequiredError && source) {
      await showConfigurationRequired(ui, runtime, source, error.configuration);
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    ui.hostStatus.textContent = `Project failed: ${message}`;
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
  ui.hostStatus.textContent = "Selecting project...";
  let pickedPath: string | undefined;

  try {
    const picked = await RemixCore.pickProjectPackage();

    if (picked.canceled || !picked.path) {
      ui.hostStatus.textContent = "Project import canceled";
      if (options.showAdminOnCancel) {
        ui.showAdminPage();
      }
      return;
    }

    pickedPath = picked.path;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    ui.hostStatus.textContent = `Project import failed: ${message}`;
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
      label: "imported package",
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
  ui.hostStatus.textContent = "Installing project...";

  let source: ProjectSource | undefined;
  try {
    const installed = await RemixCore.installProjectPackage({ path });

    ui.hostStatus.textContent = "Loading project...";
    const projectUrl = nativeFileUrlToWebViewUrl(installed.url);
    source = { label: options.label, url: projectUrl };
    const result = await runtime.start(projectUrl);
    ui.hostStatus.textContent = "Project mounted";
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
    ui.hostStatus.textContent = `Project install failed: ${message}`;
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
  ui.hostStatus.textContent = "Exiting app...";

  try {
    await runtime.stop();

    if (Capacitor.isNativePlatform()) {
      await RemixCore.exitApp();
      return;
    }

    window.close();
    ui.hostStatus.textContent = "Exit requested";
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    ui.hostStatus.textContent = `Exit failed: ${message}`;
    ui.hostErrorInfo.textContent = message;
    ui.hostExitButton.disabled = false;
    console.error(error);
  }
}

async function renderHostInfo(
  ui: HostUi,
  runtime: RemixProjectRuntime,
  result: RemixProjectStartResult,
  source: ProjectSource,
): Promise<void> {
  const devicePolicyState = await getDevicePolicyState();

  ui.projectTitle.textContent = result.manifest.name;
  ui.hostProjectInfo.textContent = formatProjectInfo(result.manifest);
  ui.hostSourceInfo.textContent = `${source.label}: ${result.baseUrl}`;
  ui.hostDeviceInfo.textContent = formatDeviceInfo(devicePolicyState);
  ui.hostPolicyInfo.textContent = formatPolicyInfo(result.manifest);
  ui.hostErrorInfo.textContent = result.rollbackReason ?? "None";
  if (result.rollbackReason)
    ui.hostStatus.textContent = "Previous project restored";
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
  ui.hostStatus.textContent = "Project constants required";
  ui.hostProjectInfo.textContent = configuration.project;
  ui.hostSourceInfo.textContent = `${source.label}: ${source.url}`;
  ui.hostDeviceInfo.textContent = formatDeviceInfo(
    await getDevicePolicyState(),
  );
  ui.hostPolicyInfo.textContent = "Waiting for required constants";
  ui.hostErrorInfo.textContent = `Missing constants: ${missing}`;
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
  ui.projectConstantsFields.replaceChildren();
  ui.projectConstantsError.textContent = "";

  for (const constant of configuration.constants) {
    const label = document.createElement("label");
    const title = document.createElement("span");
    const meta = constant.metadata as
      import("@remixapp/sdk").RemixConstantDefinition | undefined;
    title.textContent = [meta?.group, meta?.label ?? constant.id]
      .filter(Boolean)
      .join(" · ");
    if (meta?.description)
      title.append(document.createElement("br"), meta.description);
    const detail = document.createElement("small");
    detail.textContent = meta?.sensitive
      ? "Protected"
      : constant.hasDefault
        ? `Default: ${constant.default ?? ""}`
        : constant.required
          ? "Required"
          : "Optional";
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
  ui.hostStatus.textContent = "Saving constants...";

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
    ui.hostStatus.textContent = "Project mounted";
    ui.showProjectPage();
  } catch (error) {
    if (saved) {
      renderConstantsEditor(ui, runtime, source, saved);
    }
    const message = error instanceof Error ? error.message : String(error);
    ui.projectConstantsError.textContent = message;
    ui.hostStatus.textContent = `Constants save failed: ${message}`;
    ui.hostErrorInfo.textContent = message;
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

function formatProjectInfo(manifest: RemixProjectManifest): string {
  return `${manifest.name} ${manifest.version}`;
}

function formatDeviceInfo(state: RemixDevicePolicyState | undefined): string {
  if (!state) {
    return "Native device state unavailable";
  }

  return [
    `Device owner: ${yesNo(state.deviceOwner)}`,
    `Admin active: ${yesNo(state.adminActive)}`,
    `Kiosk permitted: ${yesNo(state.lockTaskPermitted)}`,
    `Kiosk active: ${yesNo(state.lockTaskActive)}`,
  ].join(" | ");
}

function formatPolicyInfo(manifest: RemixProjectManifest): string {
  return [
    `Kiosk requested: ${yesNo(manifest.kiosk ?? false)}`,
    "Foreground runtime: always enabled",
    "CPU keep-awake: always enabled",
    `Keep screen on: ${yesNo(manifest.screen?.keepOn ?? false)}`,
    `Auto brightness: ${yesNo(manifest.screen?.autoBrightness ?? false)}`,
    `Immersive: ${yesNo(manifest.screen?.immersive ?? false)}`,
    `Hide system bars: ${yesNo(manifest.screen?.hideSystemBars ?? false)}`,
    `Keyboard adjust: ${manifest.screen?.keyboard?.adjust ?? "resize"}`,
    `Keyboard state: ${manifest.screen?.keyboard?.state ?? "unspecified"}`,
    `Screen timeout: ${manifest.screen?.timeout ?? "none"}`,
    `Capture back: ${yesNo(manifest.input?.captureBack ?? false)}`,
    `Captured keys: ${manifest.input?.capturedKeys?.join(", ") || "none"}`,
  ].join("\n");
}

function yesNo(value: boolean): string {
  return value ? "Yes" : "No";
}
