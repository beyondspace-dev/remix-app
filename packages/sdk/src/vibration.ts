import type { RemixVibrationEffect, RemixVibrationSegment } from "./device.js";

const DEFAULT_FRAME_MS = 50;

/** Accepts either the length of one frame or of the whole pattern. */
export type RemixVibrationPatternOptions = {
  /** Repeats the pattern until it is stopped. Defaults to `false`. */
  repeat?: boolean;
} & (
  | {
      /** Length of one character in milliseconds. Defaults to `50`. */
      frameMs?: number;
      duration?: never;
    }
  | {
      /** Length of the whole pattern in milliseconds, played once. */
      duration?: number;
      frameMs?: never;
    }
);

/**
 * Builds a vibration pattern from text in which every character is a frame of
 * the same length. `1` to `f` set the intensity, `0` and `_` pause, and spaces
 * are ignored. Equal characters in a row become one longer segment.
 *
 * @param options A number sets `frameMs` and a boolean sets `repeat`.
 *
 * @example
 * vibrationPattern("fff_ fff__ 999");
 * vibrationPattern("fff_ fff__ 999", 80);
 * vibrationPattern("fff_ fff__ 999", { duration: 600, repeat: true });
 */
export function vibrationPattern(
  frames: string,
  options: number | boolean | RemixVibrationPatternOptions = {},
): Extract<RemixVibrationEffect, { kind: "pattern" }> {
  const intensities = [...frames.replace(/\s/g, "")].map((frame) => {
    if (!/^[\da-f_]$/i.test(frame)) {
      throw new Error(`Invalid vibration frame "${frame}"; use 0-9, a-f or _`);
    }
    return frame === "_" ? 0 : parseInt(frame, 16) / 15;
  });
  if (!intensities.some(Boolean)) {
    throw new Error("Vibration pattern must contain a vibrating frame");
  }

  const {
    repeat = false,
    frameMs,
    duration,
  }: RemixVibrationPatternOptions =
    typeof options === "number"
      ? { frameMs: options }
      : typeof options === "boolean"
        ? { repeat: options }
        : options;
  const count = intensities.length;
  const total = duration ?? (frameMs ?? DEFAULT_FRAME_MS) * count;
  if (frameMs !== undefined && duration !== undefined) {
    throw new Error("Vibration pattern accepts either frameMs or duration");
  }
  if (frameMs !== undefined && (!Number.isInteger(frameMs) || frameMs < 1)) {
    throw new Error("Vibration frameMs must be a positive integer");
  }
  if (!Number.isInteger(total) || total < count) {
    throw new Error(
      `Vibration duration must be an integer of at least ${count} for ${count} frames`,
    );
  }

  const segments: RemixVibrationSegment[] = [];
  intensities.forEach((intensity, index) => {
    const start = Math.round((total * index) / count);
    const end = Math.round((total * (index + 1)) / count);
    const previous = segments.at(-1);
    if (previous?.intensity === intensity) previous.duration += end - start;
    else segments.push({ duration: end - start, intensity });
  });
  return { kind: "pattern", segments, repeat };
}
