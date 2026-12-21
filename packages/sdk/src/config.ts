import type { UserConfigExport as ViteConfig } from "vite";

import type { RemixKey } from "./keys.js";
import type { RemixMqttConfig, RemixMqttProjectConfig } from "./mqtt.js";
import type {
  RemixNativeEventsConfig,
  RemixNativeEventsProjectConfig,
} from "./native-events.js";
import type { RemixProjectBuildInfo } from "./version.js";

/**
 * Build-time configuration for a remixApp project.
 *
 * This file is authored as `remix.config.ts` or `remix.config.js` in the
 * source project. The CLI reads it during build and converts it into a
 * normalized `project.json` manifest inside the built project package.
 */
export interface RemixConfig {
  /**
   * Project name used in the built manifest and output package file name.
   */
  name: string;

  /**
   * Stable identity used by the Host for project-scoped device data.
   *
   * When omitted, the Host falls back to `name` for backward compatibility.
   */
  projectId?: string;

  /**
   * Project version used in the built manifest and output package file name.
   */
  version: string;

  /**
   * Source entry module, relative to the project root.
   *
   * The CLI bundles this module and normalizes the built entry to
   * `src/index.js` inside the `.remixprj` package.
   */
  entry: string;

  /**
   * CSS entry files, relative to the project root.
   *
   * The CLI preserves this array order and combines these styles with CSS
   * discovered by Vite into the built `src/style.css` file. Configured style
   * files must exist; missing files are build errors.
   */
  styles?: string[];

  /**
   * Requests kiosk behavior from the Host APK for this project.
   *
   * This is a fixed startup policy from the project manifest, not reactive
   * runtime state.
   */
  kiosk?: boolean;

  /**
   * Screen policy requested from the Host APK when the project starts.
   */
  screen?: RemixScreenPolicy;

  /**
   * Hardware input policy requested from the Host APK when the project starts.
   */
  input?: RemixInputPolicy;

  /**
   * Native MQTT connections and fixed topic subscriptions.
   */
  mqtt?: RemixMqttConfig;

  /** Native rules evaluated according to each rule's Activity state policy. */
  nativeEvents?: RemixNativeEventsConfig;

  /**
   * Per-device string values reserved by this project.
   *
   * The Android Host stores overrides for the active project and replaces
   * `{{Constants.id}}` templates in supported runtime configuration fields.
   */
  constants?: RemixConstantDefinitions;

  /**
   * Whether project code is checked against the constants of this config and
   * the files in `resources/`. Defaults to `true`.
   *
   * The CLI writes the types to `.remix/types.d.ts`, which must be listed in
   * `include` of `tsconfig.json`.
   */
  types?: boolean | RemixTypesConfig;

  /**
   * Vite configuration merged into the CLI's internal build configuration.
   *
   * The CLI may override settings that would break the remixApp package
   * contract, such as output directory, entry normalization, and relative base
   * behavior.
   */
  vite?: ViteConfig;
}

/** Parts of the project that are type-checked. Each defaults to `true`. */
export interface RemixTypesConfig {
  /** Checks names and values read from `context.constants`. */
  constants?: boolean;

  /** Checks paths of files under `resources/`. */
  resources?: boolean;
}

/**
 * Normalized runtime manifest written to `project.json` inside a built project
 * package.
 *
 * The Host APK reads this file. It should not need access to source-only
 * settings such as `remix.config.ts`, source entry paths, or source style
 * paths.
 */
export interface RemixProjectManifest {
  /** Version of the `.remixprj` archive and manifest layout. */
  formatVersion: number;

  /** Version of the Host context, event, and action API required by the project. */
  runtimeApiVersion: number;

  /** Tool versions recorded for diagnostics. */
  builtWith?: RemixProjectBuildInfo;

  /**
   * Project name copied from the source config.
   */
  name: string;

  /** Stable identity for project-scoped device data. Legacy manifests may omit it. */
  projectId?: string;

  /**
   * Project version copied from the source config.
   */
  version: string;

  /**
   * Normalized built entry loaded by the Host APK.
   */
  entry: "src/index.js";

  /**
   * Normalized built stylesheet loaded by the Host APK.
   */
  styles: ["src/style.css"];

  /**
   * Kiosk policy applied by the Host APK during project startup.
   */
  kiosk?: boolean;

  /**
   * Screen policy applied by the Host APK during project startup.
   */
  screen?: RemixScreenPolicy;

  /**
   * Hardware input policy applied by the Host APK during project startup.
   */
  input?: RemixInputPolicy;

  /**
   * Normalized MQTT configuration applied by the native Host runtime.
   */
  mqtt?: RemixMqttProjectConfig;

  /** Normalized native event rules executed by the Android Host. */
  nativeEvents?: RemixNativeEventsProjectConfig;

  /** Per-device constant definitions copied from the source config. */
  constants?: RemixConstantDefinitions;
}

/**
 * Editor and validation type of a constant.
 *
 * Runtime values are always strings. The type only controls Host editor
 * controls and value validation.
 */
export type RemixConstantType = "string" | "number" | "boolean" | "select";

/** A selectable value of a `select` constant. */
export interface RemixConstantOption {
  /** Stored runtime value. Must be a non-empty string. */
  value: string;

  /** Text shown in the Host editor. Defaults to `value`. */
  label?: string;
}

/** A string constant that may be overridden independently on each device. */
export interface RemixConstantDefinition {
  /** Value used when the device does not have an override. */
  default?: string;

  /**
   * Blocks project startup when no override or default is available.
   *
   * This defaults to `false`. A definition with a default is always runnable,
   * so `required` has no additional effect in that case.
   */
  required?: boolean;

  /** Human-readable name shown in the Host editor. Defaults to the id. */
  label?: string;

  /** Help text shown in the Host editor. */
  description?: string;

  /**
   * Value type used for editor controls and validation. Defaults to `string`.
   *
   * - `number`: a decimal number such as `10`, `-2.5`, or `1e3`
   * - `boolean`: `true` or `false`
   * - `select`: one of `options`
   */
  type?: RemixConstantType;

  /** Placeholder shown in empty `string` and `number` editor fields. */
  placeholder?: string;

  /** Allowed values. Required for `select` and unsupported for other types. */
  options?: Array<string | RemixConstantOption>;

  /**
   * Minimum numeric value for `number`, or minimum length for `string`.
   */
  min?: number;

  /**
   * Maximum numeric value for `number`, or maximum length for `string`.
   */
  max?: number;

  /**
   * Regular expression that the whole value must match. Only supported for
   * `string`. Use syntax shared by JavaScript and Java regular expressions.
   */
  pattern?: string;

  /** Editor group name used to arrange related constants together. */
  group?: string;

  /** Masks the value in the Host editor. Does not encrypt stored values. */
  sensitive?: boolean;

  /**
   * Whether an empty string is accepted as a value. Defaults to `true`.
   *
   * Empty values skip type, option, range, and pattern validation unless this
   * is `false`.
   */
  allowEmpty?: boolean;
}

/** Constant definitions keyed by the identifier used in templates. */
export type RemixConstantDefinitions = Record<string, RemixConstantDefinition>;

/**
 * Fixed screen policy requested by a project.
 */
export interface RemixScreenPolicy {
  /**
   * Requests that the Host keep the screen on while the project is active.
   */
  keepOn?: boolean;

  /**
   * Allows Android automatic screen brightness while the project is active.
   *
   * The Host defaults this to `false` so field devices keep deterministic
   * brightness behavior unless a project explicitly opts into automatic
   * adjustment.
   */
  autoBrightness?: boolean;

  /**
   * Requests Android immersive mode while the project is active.
   *
   * When kiosk mode is enabled, the Host may default this to `true`.
   */
  immersive?: boolean;

  /**
   * Requests that the Host hide visible Android system bars while the project
   * is active.
   *
   * When kiosk mode is enabled, the Host may default this to `true`.
   */
  hideSystemBars?: boolean;

  /**
   * Keeps the hidden Android system bars from appearing when the user swipes
   * from an edge of the screen.
   *
   * The Host defaults this to `true`. It only applies while kiosk lock is active
   * and both `immersive` and `hideSystemBars` are enabled, on Android 12 or later.
   */
  blockSystemBars?: boolean;

  /**
   * Requested Android screen orientation while the project is active.
   *
   * The Host defaults this to `portrait` so field devices do not rotate unless
   * a project explicitly opts into another mode.
   */
  orientation?: RemixScreenOrientation;

  /**
   * Width in CSS pixels that the project is designed for, such as the width of
   * its design frame.
   *
   * The project is laid out at exactly this width on every device and scaled to
   * fill the screen. Its height follows the aspect ratio of the device. Without
   * this value the project uses the CSS width of the device.
   */
  designWidth?: number;

  /**
   * Soft keyboard behavior requested while the project is active.
   *
   * The Host applies both `adjust` and `state` natively. `adjust` defaults to
   * `resize`.
   */
  keyboard?: RemixKeyboardPolicy;

  /**
   * Requested screen timeout in milliseconds.
   *
   * Host implementations may clamp, ignore, or translate this value depending
   * on Android/device policy constraints.
   */
  timeout?: number;
}

/**
 * Screen orientation modes understood by the Host APK.
 */
export type RemixScreenOrientation =
  | "portrait"
  | "landscape"
  | "reversePortrait"
  | "reverseLandscape"
  | "sensor"
  | "fullSensor"
  | "locked"
  | "unspecified";

/**
 * Soft keyboard policy requested by a project.
 */
export interface RemixKeyboardPolicy {
  /**
   * How the project UI should react when the soft keyboard is visible.
   *
   * - `resize` shrinks the project viewport to the area above the keyboard.
   * - `pan` keeps the layout size and moves the project up until the focused
   *   input is visible.
   * - `nothing` lets the keyboard cover the project.
   *
   * Defaults to `resize`.
   */
  adjust?: RemixKeyboardAdjust;

  /**
   * Android soft keyboard visibility state request.
   *
   * This is always applied natively by the Host.
   */
  state?: RemixKeyboardState;
}

/**
 * Host-supported soft keyboard adjust modes.
 */
export type RemixKeyboardAdjust = "resize" | "pan" | "nothing";

/**
 * Host-supported Android soft keyboard state modes.
 */
export type RemixKeyboardState =
  "unspecified" | "hidden" | "alwaysHidden" | "visible" | "alwaysVisible";

/**
 * Fixed hardware input policy requested by a project.
 */
export interface RemixInputPolicy {
  /**
   * Hardware keys that the Host should capture and forward through
   * `context.events`.
   */
  capturedKeys?: RemixKey[];

  /**
   * Whether the Host should capture the Android back key for this project.
   */
  captureBack?: boolean;
}

/**
 * Defines a remixApp source config with TypeScript inference.
 */
export function defineConfig<
  const Constants extends RemixConstantDefinitions = {},
>(
  config: RemixConfig & { constants?: Constants },
): Omit<RemixConfig, "constants"> & { constants?: Constants } {
  return config;
}
