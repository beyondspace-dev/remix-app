import {
  EventBus,
  SubscriptionScope,
  createNoopHostPanelContext,
  createProjectServices,
} from "@remixapp/runtime";

import { createProjectContext, clearHostPanel } from "./context.js";
import { ProjectActionClient } from "./action-client.js";
import { RemixCore } from "@remixapp/core";
import {
  createHostKeyboardLayout,
  type HostKeyboardLayout,
} from "./keyboard-layout.js";
import { ProjectConfigurationRequiredError, loadManifest } from "./manifest.js";
import { loadProjectModule } from "./module-loader.js";
import { clearProjectMountHost, createProjectMountHost } from "./mount-host.js";
import { bindNativeProjectEvents } from "./native-events.js";
import { normalizeBaseUrl } from "./paths.js";
import { applyProjectPolicy, clearProjectPolicy } from "./policy.js";
import { loadStyles, removeStyles } from "./styles.js";
import type {
  LoadedProject,
  RemixProjectRuntimeOptions,
  RemixProjectStartResult,
} from "./types.js";

async function bounded<T>(
  promise: Promise<T>,
  ms: number,
  phase: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(phase + " timed out")), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export class RemixProjectRuntime {
  private busy = false;
  private resetting?: Promise<void>;
  private remote?: {
    id: string;
    api: ReturnType<typeof createProjectServices>;
  };
  private async transition<T>(action: () => Promise<T>): Promise<T> {
    if (this.busy) throw Error("Project transition in progress");
    this.busy = true;
    try {
      return await action();
    } finally {
      this.busy = false;
    }
  }
  get active() {
    return Boolean(this.current);
  }
  get transitioning() {
    return this.busy;
  }
  async command(command: import("@remixapp/core").ManagementCommand) {
    const remote = this.remote;
    if (!remote || remote.id !== command.runtimeId || this.busy)
      throw Error("Project changed");
    const { session } = remote.api.services;
    if (
      (command.sessionId ?? null) !== session.id ||
      (command.sessionRevision ?? 0) !== remote.api.sessionRevision
    )
      throw Error("Session changed");
    if (command.channel === "project")
      return remote.api.execute(
        command.type,
        command.args as import("@remixapp/sdk").RemixFields,
        command.issuedAt + command.expiresIn,
        () => RemixCore.executeAction({ type: "device.screen.wake" }),
      );
    if (command.type === "session.start") {
      if (typeof command.args.sessionId !== "string")
        throw Error("Invalid session ID");
      session.start(command.args.sessionId);
    } else if (command.type === "session.end") session.end();
    else throw Error("Unknown command");
  }
  private current: LoadedProject | undefined;

  constructor(
    private readonly container: HTMLElement,
    private readonly options: RemixProjectRuntimeOptions = {},
  ) {}

  async start(baseUrl: string): Promise<RemixProjectStartResult> {
    return this.transition(async () => {
      await this.stopCurrent();
      try {
        return await this.mount(baseUrl);
      } catch (error) {
        if (error instanceof ProjectConfigurationRequiredError) {
          await RemixCore.setProjectRuntimeState({
            mounted: false,
            status: "needsConfiguration",
            projectId: error.configuration.projectId,
          });
          throw error;
        }
        await RemixCore.setProjectRuntimeState({
          mounted: false,
          status: "failed",
        });
        if (!(await RemixCore.projectSlot({ operation: "failed" })).restored)
          throw error;
        console.error("Reverted failed package", error);
        const restored = await this.mount(baseUrl);
        return { ...restored, rollbackReason: String(error) };
      }
    });
  }

  private async mount(baseUrl: string): Promise<RemixProjectStartResult> {
    clearHostPanel(this.options.hostPanel);

    const normalizedBaseUrl = normalizeBaseUrl(baseUrl);
    const { manifest, configuration } = await loadManifest();
    await RemixCore.projectSlot({ operation: "begin" });
    const runtimeId = crypto.randomUUID();
    const subscriptions = new SubscriptionScope();
    const events = new EventBus(subscriptions);
    const hostPanel = this.options.hostPanel ?? createNoopHostPanelContext();
    const actions = new ProjectActionClient(() => this.reset(), hostPanel);
    let cleanup: import("@remixapp/sdk").RemixAppUnmount | undefined;
    let styleLinks: HTMLLinkElement[] = [];
    let keyboardLayout: HostKeyboardLayout | undefined;

    try {
      const nativeEvents = await bindNativeProjectEvents(
        subscriptions,
        events,
        actions,
        this.options.onKey,
      );
      const api = createProjectServices(
        configuration.projectId,
        subscriptions.lifecycle,
        (path) => new URL(path, new URL("resources/", normalizedBaseUrl)).href,
        (data) =>
          void RemixCore.managementUpdate({ ...data, runtimeId }).catch(
            console.error,
          ),
      );
      const context = createProjectContext({
        services: api.services,
        manifest,
        lifecycle: subscriptions.lifecycle,
        constants: Object.fromEntries(
          configuration.constants.flatMap((constant) =>
            constant.value === undefined ? [] : [[constant.id, constant.value]],
          ),
        ),
        baseUrl: normalizedBaseUrl,
        events,
        nativeEvents,
        actions,
      });

      await applyProjectPolicy(manifest, actions);
      keyboardLayout = await createHostKeyboardLayout(this.container, manifest);
      const mountHost = createProjectMountHost(this.container);
      styleLinks = await bounded(
        loadStyles(mountHost.shadowRoot, normalizedBaseUrl, manifest),
        10000,
        "Style load",
      );
      const module = await bounded(
        loadProjectModule(normalizedBaseUrl, manifest),
        15000,
        "Module load",
      );
      const mounting = Promise.resolve(
        module.mount(mountHost.mountContainer, context),
      );
      void mounting
        .then((fn) => {
          if (
            typeof fn === "function" &&
            subscriptions.lifecycle.signal.aborted
          )
            return fn();
        })
        .catch(console.error);
      const unmount = await bounded(mounting, 30000, "Project mount");
      cleanup = typeof unmount === "function" ? unmount : undefined;
      await RemixCore.setProjectRuntimeState({
        mounted: true,
        projectId: configuration.projectId,
        version: manifest.version,
        runtimeId,
      });
      this.remote = { id: runtimeId, api };
      api.flush();
      await RemixCore.projectSlot({ operation: "confirm" });
      subscriptions.lifecycle.setInterval(
        () =>
          void RemixCore.managementUpdate({ runtimeId }).catch(console.error),
        5000,
      );
      this.current = {
        actions,
        baseUrl: normalizedBaseUrl,
        events,
        keyboardLayout,
        manifest,
        styleLinks,
        subscriptions,
        ...(typeof unmount === "function" ? { unmount } : {}),
      };
      events.emit("project:lifecycle", { state: "mounted" });
      return {
        baseUrl: normalizedBaseUrl,
        manifest,
        configuration,
      };
    } catch (error) {
      await RemixCore.setProjectRuntimeState({ mounted: false }).catch(
        () => undefined,
      );
      this.remote = undefined;
      subscriptions.abort();
      if (cleanup)
        await bounded(Promise.resolve().then(cleanup), 3000, "Unmount").catch(
          console.error,
        );
      await keyboardLayout?.dispose().catch(console.error);
      await subscriptions.clear().catch(console.error);
      await clearProjectPolicy(actions).catch((cleanupError) => {
        console.warn("Failed to clear project policy", cleanupError);
      });
      clearHostPanel(this.options.hostPanel);
      removeStyles(styleLinks);
      clearProjectMountHost(this.container);
      throw error;
    }
  }

  async stop(): Promise<void> {
    return this.transition(() => this.stopCurrent());
  }

  private async stopCurrent(): Promise<void> {
    this.remote = undefined;
    const current = this.current;

    if (!current) {
      return;
    }

    this.current = undefined;
    await RemixCore.setProjectRuntimeState({ mounted: false }).catch(
      () => undefined,
    );
    current.events.emit("project:lifecycle", { state: "destroyed" });
    current.subscriptions.abort();

    try {
      await bounded(
        Promise.resolve().then(() => current.unmount?.()),
        3000,
        "Unmount",
      ).catch(console.error);
    } finally {
      try {
        await current.subscriptions.clear();
      } finally {
        try {
          await current.keyboardLayout.dispose();
        } finally {
          try {
            await clearProjectPolicy(current.actions);
          } finally {
            clearHostPanel(this.options.hostPanel);
            removeStyles(current.styleLinks);
            clearProjectMountHost(this.container);
          }
        }
      }
    }
  }

  async reset(): Promise<void> {
    if (this.resetting) return this.resetting;
    const baseUrl = this.current?.baseUrl;

    if (!baseUrl) {
      throw new Error("Cannot reset because no project is mounted");
    }

    this.resetting = this.start(baseUrl)
      .then(() => {})
      .finally(() => {
        this.resetting = undefined;
      });
    return this.resetting;
  }
}
