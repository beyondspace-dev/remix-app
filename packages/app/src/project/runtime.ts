import {
  EventBus,
  SubscriptionScope,
  bounded,
  clearAudioCache,
  createNoopHostPanelContext,
  createProjectFrame,
  createProjectServices,
  guardProjectContext,
  ProjectViewport,
  withFlows,
  type ProjectFrame,
} from "@remixapp/runtime";

import { createProjectContext, clearHostPanel } from "./context.js";
import { ProjectActionClient } from "./action-client.js";
import { RemixCore } from "@remixapp/core";
import { ProjectConfigurationRequiredError, loadManifest } from "./manifest.js";
import { loadProjectModule } from "./module-loader.js";
import { bindNativeProjectEvents } from "./native-events.js";
import { normalizeBaseUrl } from "./paths.js";
import { applyProjectPolicy, clearProjectPolicy } from "./policy.js";
import { loadStyles } from "./styles.js";
import type {
  LoadedProject,
  RemixProjectRuntimeOptions,
  RemixProjectStartResult,
} from "./types.js";

function reportLateCall(path: string, error: Error): void {
  console.warn(error);
  void RemixCore.managementUpdate({
    log: `Blocked late project call: ${path}`,
  }).catch(console.error);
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
    clearAudioCache();
    return this.launch(baseUrl);
  }

  private async launch(baseUrl: string): Promise<RemixProjectStartResult> {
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
        clearAudioCache();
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
    let frame: ProjectFrame | undefined;

    try {
      const viewport = new ProjectViewport(
        this.container,
        manifest.screen?.designWidth,
      );
      const nativeEvents = await bindNativeProjectEvents(
        subscriptions,
        events,
        actions,
        this.options.onKey,
        viewport,
      );
      const api = createProjectServices(
        configuration.projectId,
        subscriptions.lifecycle,
        (path) => new URL(path, new URL("resources/", normalizedBaseUrl)).href,
        () => frame?.document ?? document,
        (data) =>
          void RemixCore.managementUpdate({ ...data, runtimeId }).catch(
            console.error,
          ),
      );
      const projectContext = createProjectContext({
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
        viewport,
      });
      const context = guardProjectContext(
        withFlows(projectContext, subscriptions, (operator) => {
          api.setFlows(operator.flows);
          this.options.onFlows?.(operator);
        }),
        subscriptions.revoked,
        reportLateCall,
      );

      await applyProjectPolicy(manifest, actions);
      const projectFrame = await bounded(
        createProjectFrame(
          this.container,
          new URL("project-frame.html", document.baseURI).href,
          context,
          viewport,
        ),
        10000,
        "Frame load",
      );
      frame = projectFrame;
      await bounded(
        loadStyles(projectFrame.document, normalizedBaseUrl, manifest),
        10000,
        "Style load",
      );
      const module = await bounded(
        loadProjectModule(projectFrame, normalizedBaseUrl, manifest),
        15000,
        "Module load",
      );
      const unmount = await bounded(
        Promise.race([
          Promise.resolve(module.mount(projectFrame.container, context)),
          projectFrame.navigated.then(() => {
            throw new Error("Project document navigated during mount");
          }),
        ]),
        30000,
        "Project mount",
      );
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
        frame: projectFrame,
        manifest,
        subscriptions,
        ...(typeof unmount === "function" ? { unmount } : {}),
      };
      void projectFrame.navigated.then(() =>
        this.recoverNavigation(projectFrame),
      );
      if (!this.container.hidden) projectFrame.focus();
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
      subscriptions.revoke();
      frame?.dispose();
      this.container.replaceChildren();
      await subscriptions.clear().catch(console.error);
      await clearProjectPolicy(actions).catch((cleanupError) => {
        console.warn("Failed to clear project policy", cleanupError);
      });
      clearHostPanel(this.options.hostPanel);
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
      current.subscriptions.revoke();
      current.frame.dispose();
      try {
        await current.subscriptions.clear();
      } finally {
        try {
          await clearProjectPolicy(current.actions);
        } finally {
          clearHostPanel(this.options.hostPanel);
        }
      }
    }
  }

  private async recoverNavigation(frame: ProjectFrame): Promise<void> {
    while (this.busy) await new Promise((resolve) => setTimeout(resolve, 50));
    if (this.current?.frame !== frame) return;
    console.warn("Project document navigated; resetting the project");
    void RemixCore.managementUpdate({
      log: "Project document navigated: resetting",
    }).catch(console.error);
    await this.reset().catch(console.error);
  }

  focus(): void {
    this.current?.frame.focus();
  }

  async reset(): Promise<void> {
    if (this.resetting) return this.resetting;
    const baseUrl = this.current?.baseUrl;

    if (!baseUrl) {
      throw new Error("Cannot reset because no project is mounted");
    }

    this.resetting = this.launch(baseUrl)
      .then(() => {})
      .finally(() => {
        this.resetting = undefined;
      });
    return this.resetting;
  }
}
