import type { RemixSource } from "./project-types.js";

export type RemixData =
  null | string | number | boolean | RemixData[] | { [key: string]: RemixData };
export type RemixFields = Record<string, RemixData>;
export interface RemixManagerParameter {
  type: "string" | "boolean" | "integer" | "number" | "json";
  label?: string;
  required?: boolean;
  min?: number;
  max?: number;
}
export interface RemixManagerCommand {
  label: string;
  parameters?: Record<string, RemixManagerParameter>;
  execution?: "require-active" | "wake-and-run" | "wait-until-active";
  timeout?: number;
  handler(args: RemixFields, signal: AbortSignal): unknown;
}
export interface RemixStorage {
  get<T extends RemixData = RemixData>(key: string): T | undefined;
  has(key: string): boolean;
  set(key: string, value: RemixData): void;
  remove(key: string): void;
  clear(): void;
}
export interface RemixProjectServices {
  manager: {
    state: { set(value: RemixFields): void; patch(value: RemixFields): void };
    commands: {
      register(type: string, options: RemixManagerCommand): () => void;
    };
    events: { emit(type: string, data?: RemixData): void };
  };
  session: {
    readonly id: string | null;
    readonly state: "waiting" | "running" | "ended";
    readonly startedAt: number | null;
    readonly elapsed: number;
    start(id: string): void;
    end(): void;
    reset(): void;
    on(event: "started" | "ended" | "reset", listener: () => void): () => void;
  };
  storage: {
    session: RemixStorage;
    project: RemixStorage;
    device: RemixStorage;
  };
  audio: RemixAudio;
  images: RemixImages;
}

/**
 * Prepares images so they appear in the first frame that shows them.
 *
 * `<img>` and CSS that use the same file then show it without a blank frame.
 * Preloaded images are kept until `unload()` or until the project stops.
 */
export interface RemixImages {
  /**
   * Loads and decodes images. Resolves when all of them are ready and rejects
   * when one cannot be loaded. Images that are already kept are not loaded again.
   */
  preload<Source extends string>(
    sources: RemixSource<Source> | readonly RemixSource<Source>[],
  ): Promise<void>;

  /** Releases preloaded images, or all of them when `sources` is omitted. */
  unload<Source extends string>(
    sources?: RemixSource<Source> | readonly RemixSource<Source>[],
  ): void;
}

/**
 * How playback ended: the file finished, or `stop()` or a restart cut it off.
 */
export type RemixSoundEnd = "finished" | "stopped";

/**
 * When a preloaded file leaves memory.
 *
 * - `afterPlay`: once its playback ends, or on reset if it was never played.
 * - `onReset`: when the project resets.
 * - `never`: only by `unload()`, an app restart or a new deployment.
 */
export type RemixAudioUnload = "afterPlay" | "onReset" | "never";

export interface RemixPreloadOptions {
  /** Defaults to `afterPlay`. */
  unload?: RemixAudioUnload;
}

export interface RemixPlayOptions {
  /** Repeats until stopped. Defaults to `false`. */
  loop?: boolean;

  /**
   * Gain from 0 to 4. Defaults to 1, the level of the file. Higher values
   * amplify the file and may distort.
   */
  volume?: number;

  /** Fade-in time in milliseconds. Defaults to 0. */
  fadeIn?: number;

  /**
   * Plays on top of sounds already playing from the same path. By default they
   * are stopped first.
   */
  overlap?: boolean;
}

/**
 * One playback started by `context.audio.play()`.
 */
export interface RemixSound {
  readonly path: string;

  /**
   * Resolves when playback finishes or is stopped. It stays pending when the
   * project itself stops, so follow-up steps do not run.
   */
  readonly ended: Promise<RemixSoundEnd>;

  pause(): void;

  /** Continues from the paused position. */
  resume(): Promise<void>;

  /**
   * Changes the gain from 0 to 4, optionally over `fade` milliseconds.
   */
  setVolume(volume: number, fade?: number): void;

  /** Stops playback, optionally after fading out for `fadeOut` milliseconds. */
  stop(fadeOut?: number): void;
}

/**
 * Plays files under the project `resources` directory and imported files.
 */
export interface RemixAudio {
  /**
   * Decodes files into memory so they start without delay.
   *
   * Decoded audio is much larger than its file, about 0.4 MB per second in
   * stereo, so leave long files out. Files that are already preloaded resolve at
   * once and take the options of the latest call.
   */
  preload<Source extends string>(
    sources: RemixSource<Source> | readonly RemixSource<Source>[],
    options?: RemixPreloadOptions,
  ): Promise<void>;

  /**
   * Releases preloaded files, or all of them when `sources` is omitted. Sounds
   * that are playing continue to the end.
   */
  unload<Source extends string>(
    sources?: RemixSource<Source> | readonly RemixSource<Source>[],
  ): void;

  /**
   * Plays a preloaded file from memory and any other file while reading it.
   *
   * Resolves when playback starts. Use `ended` to wait for its end.
   */
  play<Source extends string>(
    source: RemixSource<Source>,
    options?: RemixPlayOptions,
  ): Promise<RemixSound>;

  /** Stops every sound playing from the file. */
  stop<Source extends string>(
    source: RemixSource<Source>,
    fadeOut?: number,
  ): void;

  stopAll(fadeOut?: number): void;
}
