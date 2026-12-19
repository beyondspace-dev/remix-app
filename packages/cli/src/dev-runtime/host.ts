import { installSimulator, resolveDevManifest } from "./simulator.js";
import type {
  RemixActionArgsMap,
  RemixActionType,
  RemixAppMount,
  RemixAppUnmount,
  RemixFlowScope,
  RemixHostPanelContext,
  RemixKeyEvent,
  RemixVibrationEffect,
} from "@remixapp/sdk";
import { normalizeRemixActionCall } from "@remixapp/sdk";
import {
  EventBus,
  SubscriptionScope,
  bounded,
  createFlowPanel,
  createHostPanelContext,
  createProjectFrame,
  createCameraContext,
  createProjectServices,
  createScreenHold,
  clearAudioCache,
  guardProjectContext,
  ProjectViewport,
  withFlows,
  type ProjectFrame,
} from "@remixapp/runtime";

import { setBrowserBrightness, setBrowserOrientation } from "./browser.js";
import { installDeviceView, type DeviceView } from "./device-view.js";
import { clearDevHostPanel, createDevHost, renderRunState } from "./dom.js";
import {
  installDevControls,
  installKeyboardBridge,
  type DevWindowBridge,
} from "./input.js";
import { installDevLog, type DevLog } from "./log.js";
import { installScreen, type DevScreen } from "./screen.js";
import {
  createKeyboardContext,
  createStatusContext,
  type DevStatusContext,
} from "./status.js";
import { installTouchMode } from "./touch.js";
import type {
  DeviceState,
  RemixDevHostController,
  RemixDevHostOptions,
} from "./types.js";

export function startRemixDevHost(
  options: RemixDevHostOptions,
): RemixDevHostController {
  const host = new RemixDevHost(options);
  host.start();
  return host;
}

class RemixDevHost implements RemixDevHostController {
  private readonly dev: ReturnType<typeof resolveDevManifest>;
  private readonly deviceState: DeviceState;
  private readonly root: HTMLElement;
  private readonly viewport: ProjectViewport;
  private readonly view: DeviceView;
  private readonly log: DevLog;
  private readonly screen: DevScreen;
  private emitScreenStatus: () => void = () => undefined;
  private events: EventBus;
  private frame: ProjectFrame | undefined;
  private frameBridges: DevWindowBridge[] = [];
  private mounted = false;
  private failed = false;
  private queue: Promise<void> = Promise.resolve();
  private resetting: Promise<void> | undefined;
  private projectSubscriptions = new SubscriptionScope();
  private projectUnmount: RemixAppUnmount | undefined;
  private wakeLock: WakeLockSentinel | undefined;
  private vibrationRepeatTimer: number | undefined;

  constructor(private readonly options: RemixDevHostOptions) {
    this.root = createDevHost(options.manifest.name);
    this.view = installDeviceView();
    this.log = installDevLog();
    this.dev = resolveDevManifest(
      options.manifest,
      document.querySelector("[data-dev-constants]")!,
    );
    options.manifest = this.dev.manifest;
    this.viewport = new ProjectViewport(
      this.root,
      options.manifest.screen?.designWidth,
    );
    this.deviceState = {
      screenOn: true,
      keepScreenOn: options.manifest.screen?.keepOn ?? false,
      screenHold: false,
      autoBrightness: options.manifest.screen?.autoBrightness ?? false,
      brightness: 1,
      screenTimeout: options.manifest.screen?.timeout,
      orientation: options.manifest.screen?.orientation ?? "portrait",
      capturedKeys: new Set(options.manifest.input?.capturedKeys ?? []),
      captureBack: options.manifest.input?.captureBack ?? true,
    };
    this.events = new EventBus(this.projectSubscriptions);
    this.screen = installScreen({
      deviceState: this.deviceState,
      emitLifecycle: (event) => this.events.emit("project:lifecycle", event),
      emitStatus: () => this.emitScreenStatus(),
    });
  }

  start(): void {
    void this.applyInitialPolicy();
    this.frameBridges = [
      installKeyboardBridge({
        deviceState: this.deviceState,
        emitKey: (event) => this.emitKey(event),
      }),
      this.screen.attach,
    ];
    window.addEventListener("message", this.onProjectUpdated);
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    this.restart();
    installDevControls({
      emitKey: (event) => this.emitKey(event),
      resetProject: () => this.restart(),
    });
    installTouchMode(() => this.restart());
  }

  refreshResources(): void {
    clearAudioCache();
  }

  recoverProject(): void {
    if (this.failed) this.restart();
  }

  async dispose(): Promise<void> {
    window.removeEventListener("message", this.onProjectUpdated);
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    await this.enqueue(() => this.stopProject());
  }

  private readonly onProjectUpdated = (event: MessageEvent): void => {
    if (
      event.data === "remix:project-updated" &&
      event.source === this.frame?.window
    ) {
      this.restart();
    }
  };

  private readonly onVisibilityChange = (): void => {
    if (!document.hidden) void this.updateWakeLock();
  };

  private enqueue(action: () => Promise<void>): Promise<void> {
    const next = this.queue.then(action);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private restart(): void {
    void this.resetProject().catch(console.error);
  }

  private async startProject(): Promise<void> {
    this.failed = false;
    if (this.dev.missing) {
      renderRunState("실행 대기", "필수 상수를 입력하고 적용하세요.");
      return;
    }
    renderRunState("마운트 중");
    this.projectSubscriptions = new SubscriptionScope();
    this.events = new EventBus(this.projectSubscriptions);

    try {
      const context = guardProjectContext(
        withFlows(
          this.createContext(this.events, this.projectSubscriptions),
          this.projectSubscriptions,
          createFlowPanel(
            document.querySelector<HTMLElement>("[data-remix-project-flows]"),
            {
              setStatus: (status, failed) => this.log("flow", status, failed),
            },
          ),
        ),
        this.projectSubscriptions.revoked,
        (_path, error) => console.warn(error),
      );
      const frame = await bounded(
        createProjectFrame(
          this.root,
          this.options.frameUrl,
          context,
          this.viewport,
        ),
        10000,
        "Frame load",
      );
      this.frame = frame;
      for (const attach of this.frameBridges) attach(frame.window);

      const { mount } = (await frame.load(this.options.moduleUrl)) as {
        mount?: RemixAppMount;
      };
      if (typeof mount !== "function") {
        throw new Error(
          "Project entry must export a mount(container, context) function",
        );
      }

      const unmount = await bounded(
        Promise.race([
          Promise.resolve(mount(frame.container, context)),
          frame.navigated.then(() => {
            throw new Error("Project document navigated during mount");
          }),
        ]),
        30000,
        "Project mount",
      );
      this.projectUnmount = typeof unmount === "function" ? unmount : undefined;
      this.mounted = true;
      void frame.navigated.then(() => {
        if (this.frame !== frame) return;
        console.warn("Project document navigated; resetting the project");
        this.restart();
      });
      if (document.activeElement === document.body) frame.focus();
      this.events.emit("project:lifecycle", { state: "mounted" });
      renderRunState("실행 중");
    } catch (error) {
      this.failed = true;
      this.projectSubscriptions.abort();
      this.releaseFrame();
      await this.projectSubscriptions.clear().catch(console.error);
      clearDevHostPanel();
      const message = error instanceof Error ? error.message : String(error);
      renderRunState("마운트 실패", message);
      this.log("project", message, true);
      throw error;
    }
  }

  private async stopProject(): Promise<void> {
    this.stopVibration();
    if (!this.mounted) {
      return;
    }

    this.mounted = false;
    renderRunState("중지됨");
    this.events.emit("project:lifecycle", { state: "destroyed" });
    this.projectSubscriptions.abort();

    try {
      await bounded(
        Promise.resolve().then(() => this.projectUnmount?.()),
        3000,
        "Unmount",
      ).catch(console.error);
    } finally {
      this.projectUnmount = undefined;
      this.releaseFrame();
      try {
        await this.projectSubscriptions.clear();
      } finally {
        clearDevHostPanel();
      }
    }
  }

  private releaseFrame(): void {
    this.projectSubscriptions.revoke();
    this.frame?.dispose();
    this.frame = undefined;
    this.root.replaceChildren();
  }

  private resetProject(): Promise<void> {
    this.resetting ??= this.enqueue(async () => {
      try {
        await this.stopProject();
      } finally {
        this.resetting = undefined;
      }
      await this.startProject();
    });
    return this.resetting;
  }

  private createContext(
    events: EventBus,
    subscriptions: SubscriptionScope,
  ): RemixFlowScope {
    const statusContext = createStatusContext(subscriptions, this.deviceState);
    const keyboardContext = createKeyboardContext(subscriptions, this.viewport);
    const emitKeyboard = () => keyboardContext.emit();
    this.emitScreenStatus = () => statusContext.screen.emit();
    const hostPanel = createHostPanelContext({
      statusRoot: document.querySelector<HTMLElement>(
        "[data-remix-project-panel-status]",
      ),
      buttonRoot: document.querySelector<HTMLElement>(
        "[data-remix-project-panel-buttons]",
      ),
      setStatus: (status, failed) => this.log("panel", status, failed),
    });
    const invoke = (type: RemixActionType, args?: Record<string, unknown>) =>
      this.executeAction(type, args, statusContext, hostPanel);

    events.bindSource("device:status:battery", statusContext.battery);
    events.bindSource("device:status:network", statusContext.network);
    events.bindSource("device:status:screen", statusContext.screen);
    events.bindSource("device:status:keyboard", keyboardContext);

    const simulator = installSimulator(
      this.dev.manifest,
      events,
      subscriptions,
      statusContext,
      this.screen,
      this.log,
      invoke,
    );
    window.visualViewport?.addEventListener("resize", emitKeyboard);
    window.addEventListener("resize", emitKeyboard);
    subscriptions.add(() => {
      window.visualViewport?.removeEventListener("resize", emitKeyboard);
      window.removeEventListener("resize", emitKeyboard);
    });

    return {
      ...createProjectServices(
        this.options.manifest.projectId ?? this.options.manifest.name,
        subscriptions.lifecycle,
        (path) => new URL("resources/" + path, window.location.href).href,
      ).services,
      lifecycle: subscriptions.lifecycle,
      project: {
        name: this.options.manifest.name,
        version: this.options.manifest.version,
        manifest: this.options.manifest,
        reset: () => invoke("project.reset"),
      },
      constants: Object.freeze({ ...this.dev.values }),
      resources: {
        url: (resourcePath) =>
          new URL(`resources/${resourcePath}`, window.location.href).href,
      },
      device: {
        screen: {
          getPixelRatio: this.viewport.getPixelRatio,
          wake: async () => {
            await invoke("device.screen.wake");
          },
          keepAwake: createScreenHold(
            subscriptions.lifecycle.signal,
            async (enabled) => {
              this.deviceState.screenHold = enabled;
              if (enabled) this.screen.setOn(true);
              await this.updateWakeLock();
              statusContext.screen.emit();
            },
          ),
          setKeepOn: async (enabled) => {
            await invoke("device.screen.setKeepOn", { enabled });
          },
          setAutoBrightness: async (enabled) => {
            await invoke("device.screen.setAutoBrightness", { enabled });
          },
          setBrightness: async (brightness) => {
            await invoke("device.screen.setBrightness", { brightness });
          },
          setOrientation: async (orientation) => {
            await invoke("device.screen.setOrientation", { orientation });
          },
          setTimeout: async (timeout) => {
            await invoke("device.screen.setTimeout", { timeout });
          },
        },
        status: statusContext,
        keyboard: keyboardContext,
        input: {
          captureBack: async (enabled) => {
            await invoke("device.input.captureBack", { enabled });
          },
          captureKeys: async (keys) => {
            await invoke("device.input.captureKeys", { keys });
          },
        },
        audio: {
          getVolume: async () => 1,
          setVolume: async (volume) => {
            await invoke("device.audio.setVolume", { volume });
          },
        },
        vibration: {
          play: async (effect) => {
            await invoke("device.vibration.play", effect);
          },
          trigger: async (duration, intensity = 1) => {
            await invoke("device.vibration.play", {
              kind: "oneShot",
              duration,
              intensity,
            });
          },
          stop: async () => {
            await invoke("device.vibration.stop");
          },
        },
        camera: createCameraContext(subscriptions.lifecycle.signal),
      },
      events,
      mqtt: {
        getStatus: async (connection) => simulator.connected(connection),
        publish: simulator.publish,
      },
      host: {
        panel: {
          buttons: {
            set: (buttons) => {
              void invoke("host.panel.buttons.set", { buttons });
            },
            clear: () => {
              void invoke("host.panel.buttons.clear");
            },
          },
          status: {
            set: (status) => {
              void invoke("host.panel.status.set", { status });
            },
            setText: (id, text) => {
              void invoke("host.panel.status.setText", { id, text });
            },
            remove: (id) => {
              void invoke("host.panel.status.remove", { id });
            },
            clear: () => {
              void invoke("host.panel.status.clear");
            },
          },
        },
      },
    };
  }

  private async executeAction(
    type: RemixActionType,
    args: Record<string, unknown> | undefined,
    statusContext: DevStatusContext,
    hostPanel: RemixHostPanelContext,
  ): Promise<void> {
    const action = normalizeRemixActionCall({ type, args });
    this.log(action.type, action.args);

    switch (action.type) {
      case "device.screen.wake":
        this.screen.setOn(true);
        await this.requestWakeLock();
        statusContext.screen.emit();
        return;
      case "device.screen.setKeepOn": {
        const { enabled } =
          action.args as RemixActionArgsMap["device.screen.setKeepOn"];
        this.deviceState.keepScreenOn = enabled;
        await this.updateWakeLock();
        statusContext.screen.emit();
        return;
      }
      case "device.screen.setAutoBrightness": {
        const { enabled } =
          action.args as RemixActionArgsMap["device.screen.setAutoBrightness"];
        this.deviceState.autoBrightness = enabled;
        statusContext.screen.emit();
        return;
      }
      case "device.screen.setBrightness": {
        const { brightness } =
          action.args as RemixActionArgsMap["device.screen.setBrightness"];
        this.deviceState.brightness = brightness;
        setBrowserBrightness(brightness);
        statusContext.screen.emit();
        return;
      }
      case "device.screen.setOrientation": {
        const { orientation } =
          action.args as RemixActionArgsMap["device.screen.setOrientation"];
        this.deviceState.orientation = orientation;
        this.view.setOrientation(orientation);
        await setBrowserOrientation(orientation);
        document.documentElement.dataset.remixOrientation = orientation;
        statusContext.screen.emit();
        return;
      }
      case "device.screen.setTimeout": {
        const { timeout } =
          action.args as RemixActionArgsMap["device.screen.setTimeout"];
        this.deviceState.screenTimeout = timeout ?? undefined;
        statusContext.screen.emit();
        return;
      }
      case "device.input.captureBack": {
        const { enabled } =
          action.args as RemixActionArgsMap["device.input.captureBack"];
        this.deviceState.captureBack = enabled;
        return;
      }
      case "device.input.captureKeys": {
        const { keys } =
          action.args as RemixActionArgsMap["device.input.captureKeys"];
        this.deviceState.capturedKeys = new Set(keys);
        return;
      }
      case "device.audio.setVolume":
      case "mqtt.publish":
        return;
      case "device.vibration.play":
        this.playVibration(
          action.args as RemixActionArgsMap["device.vibration.play"],
        );
        return;
      case "device.vibration.stop":
        this.stopVibration();
        return;
      case "project.reset":
        if (!this.mounted) {
          throw new Error("Cannot reset because no project is mounted");
        }
        await this.resetProject();
        return;
      case "host.panel.buttons.set":
        hostPanel.buttons.set(
          (action.args as RemixActionArgsMap["host.panel.buttons.set"]).buttons,
        );
        return;
      case "host.panel.buttons.clear":
        hostPanel.buttons.clear();
        return;
      case "host.panel.status.set":
        hostPanel.status.set(
          (action.args as RemixActionArgsMap["host.panel.status.set"]).status,
        );
        return;
      case "host.panel.status.setText": {
        const { id, text } =
          action.args as RemixActionArgsMap["host.panel.status.setText"];
        hostPanel.status.setText(id, text);
        return;
      }
      case "host.panel.status.remove":
        hostPanel.status.remove(
          (action.args as RemixActionArgsMap["host.panel.status.remove"]).id,
        );
        return;
      case "host.panel.status.clear":
        hostPanel.status.clear();
    }
  }

  private emitKey(event: RemixKeyEvent): void {
    if (!this.deviceState.screenOn) return;
    this.events.emit("device:key", event);
  }

  private async applyInitialPolicy(): Promise<void> {
    document.documentElement.dataset.remixOrientation =
      this.deviceState.orientation;
    setBrowserBrightness(this.deviceState.brightness);

    this.view.setOrientation(this.deviceState.orientation);
    await this.updateWakeLock();

    await setBrowserOrientation(this.deviceState.orientation);
  }

  private async updateWakeLock(): Promise<void> {
    if (this.deviceState.keepScreenOn || this.deviceState.screenHold) {
      await this.requestWakeLock();
    } else {
      await this.releaseWakeLock();
    }
  }

  private async requestWakeLock(): Promise<void> {
    if (this.wakeLock || !("wakeLock" in navigator)) {
      return;
    }

    try {
      this.wakeLock = await navigator.wakeLock.request("screen");
      this.wakeLock.addEventListener("release", () => {
        this.wakeLock = undefined;
      });
    } catch {
      this.wakeLock = undefined;
    }
  }

  private async releaseWakeLock(): Promise<void> {
    try {
      await this.wakeLock?.release();
    } finally {
      this.wakeLock = undefined;
    }
  }

  private playVibration(effect: RemixVibrationEffect): void {
    this.stopVibration();
    const pattern = browserVibrationPattern(effect);
    navigator.vibrate?.(pattern);

    if (effect.kind !== "pattern" || !effect.repeat) {
      return;
    }

    const duration = effect.segments.reduce(
      (total, segment) => total + segment.duration,
      0,
    );
    const replay = () => {
      navigator.vibrate?.(pattern);
      this.vibrationRepeatTimer = window.setTimeout(replay, duration);
    };
    this.vibrationRepeatTimer = window.setTimeout(replay, duration);
  }

  private stopVibration(): void {
    if (this.vibrationRepeatTimer !== undefined) {
      window.clearTimeout(this.vibrationRepeatTimer);
      this.vibrationRepeatTimer = undefined;
    }
    navigator.vibrate?.(0);
  }
}

function browserVibrationPattern(
  effect: RemixVibrationEffect,
): number | number[] {
  if (effect.kind === "oneShot") {
    return effect.duration;
  }
  if (effect.kind === "preset") {
    switch (effect.preset) {
      case "tick":
        return 20;
      case "click":
        return 35;
      case "heavyClick":
        return 60;
      case "doubleClick":
        return [35, 60, 35];
    }
  }

  const states: Array<{ on: boolean; duration: number }> = [];
  for (const segment of effect.segments) {
    const on = (segment.intensity ?? 1) > 0;
    const previous = states.at(-1);
    if (previous?.on === on) {
      previous.duration += segment.duration;
    } else {
      states.push({ on, duration: segment.duration });
    }
  }

  const pattern = states.map((state) => state.duration);
  if (!states[0].on) pattern.unshift(0);
  return pattern;
}

function encodeBase64(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary);
}
