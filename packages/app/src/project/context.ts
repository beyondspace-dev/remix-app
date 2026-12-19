import type { EventBus, ProjectViewport } from "@remixapp/runtime";
import type {
  RemixConstantsContext,
  RemixFlowScope,
  RemixHostPanelContext,
  RemixLifecycleContext,
  RemixProjectManifest,
} from "@remixapp/sdk";

import { createDeviceContext } from "./device-context.js";
import {
  createHostPanelActionContext,
  type ProjectActionClient,
} from "./action-client.js";
import type { NativeProjectEventBindings } from "./native-events.js";

export interface ProjectContextOptions {
  services: import("@remixapp/sdk").RemixProjectServices;
  manifest: RemixProjectManifest;
  baseUrl: string;
  events: EventBus;
  lifecycle: RemixLifecycleContext;
  nativeEvents: NativeProjectEventBindings;
  actions: ProjectActionClient;
  constants: RemixConstantsContext;
  viewport: ProjectViewport;
}

export function createProjectContext(
  options: ProjectContextOptions,
): RemixFlowScope {
  return {
    ...options.services,
    lifecycle: options.lifecycle,
    project: {
      name: options.manifest.name,
      version: options.manifest.version,
      manifest: options.manifest,
      reset: () => options.actions.invoke("project.reset"),
    },
    constants: Object.freeze({ ...options.constants }),
    resources: {
      url: (resourcePath) =>
        new URL(resourcePath, new URL("resources/", options.baseUrl)).href,
    },
    device: createDeviceContext(
      options.actions,
      options.lifecycle.signal,
      options.nativeEvents.status,
      options.nativeEvents.keyboard,
      options.viewport,
    ),
    events: options.events,
    mqtt: options.nativeEvents.mqtt,
    host: {
      panel: createHostPanelActionContext(options.actions),
    },
  };
}

export function clearHostPanel(
  hostPanel: RemixHostPanelContext | undefined,
): void {
  hostPanel?.buttons.clear();
  hostPanel?.status.clear();
}
