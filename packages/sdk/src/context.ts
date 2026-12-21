import type { RemixDeviceContext } from './device.js'
import type { RemixEventContext, RemixEventUnsubscribe } from './events.js'
import type { RemixFlowFactory } from './flow.js'
import type { RemixHostContext } from './host.js'
import type { RemixMqttContext } from './mqtt.js'
import type { RemixProjectContext } from './project.js'
import type { RemixResourceContext } from './resources.js'

/**
 * Project entry function called by the Host APK after loading `src/index.js`.
 *
 * Project modules should export this as `mount`. The Host provides a DOM
 * container and a `RemixAppContext` that exposes project metadata, resources,
 * device controls, and Host events.
 */
export type RemixAppMount = (
  container: HTMLElement,
  context: RemixAppContext
) => void | Promise<void> | RemixAppUnmount | Promise<RemixAppUnmount>

/**
 * Optional cleanup function returned by `RemixAppMount`.
 *
 * The Host calls this when the project is unloaded or replaced. Project code
 * should release resources it created outside the Host context, such as
 * global DOM listeners, timers, and external client subscriptions. The Host
 * automatically clears context-owned event and status subscriptions when the
 * project is unmounted.
 */
export type RemixAppUnmount = () => void | Promise<void>

/**
 * Runtime context passed from the Host APK to the project.
 *
 * This is the main SDK surface project code uses to access Host-provided
 * capabilities. Project code should use this context instead of importing
 * Capacitor plugins or `@remixapp/core` directly.
 */
import type { RemixProjectServices } from "./services.js";
export interface RemixAppContext extends RemixProjectServices {
  /**
   * Browser work that is automatically cancelled when this project instance
   * is unmounted, reset, replaced, or fails to mount.
   */
  lifecycle: RemixLifecycleContext

  /**
   * Metadata and manifest information for the currently loaded project.
   */
  project: RemixProjectContext

  /**
   * Effective per-device constant values resolved by the Host.
   *
   * Device overrides take precedence over project defaults. Optional constants
   * without either value are omitted from this readonly object.
   */
  constants: RemixConstantsContext

  /**
   * Access to files inside the project's built `resources/` directory.
   */
  resources: RemixResourceContext

  /**
   * Host-provided device controls.
   */
  device: RemixDeviceContext

  /**
   * Host-provided event subscription API.
   */
  events: RemixEventContext

  /**
   * Native MQTT commands for connections declared in the project manifest.
   */
  mqtt: RemixMqttContext

  /**
   * Host UI and administration controls exposed to project code.
   */
  host: RemixHostContext

  /**
   * Optional. Defines a named set of states whose resources are released
   * automatically when the flow moves on.
   */
  flow: RemixFlowFactory
}

/** Browser work owned by the current project mount. */
export interface RemixLifecycleContext {
  /** Aborted when the current project mount is no longer active. */
  readonly signal: AbortSignal

  /** Schedules a one-shot callback and returns a function that cancels it. */
  setTimeout(callback: () => void, delay: number): RemixEventUnsubscribe

  /** Schedules a repeating callback and returns a function that cancels it. */
  setInterval(callback: () => void, delay: number): RemixEventUnsubscribe
}

/** Effective project constants exposed to mounted project code. */
export type RemixConstantsContext = RemixProjectTypes extends {
  constants: infer Values
}
  ? Values
  : Readonly<Record<string, string>>
