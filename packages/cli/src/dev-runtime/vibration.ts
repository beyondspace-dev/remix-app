import type { RemixVibrationEffect } from "@remixapp/sdk";
import { createVibrationSound } from "./vibration-sound.js";

const PEAK_HOLD = 1000;
const SOUND_KEY = "remix:dev:vibration-sound";

export interface VibrationStep {
  duration: number;
  intensity: number;
}

export interface DevVibration {
  /**
   * Replaces the current vibration. With `onEnd` it is a preview, which is
   * always audible and reports when it ends or is replaced.
   */
  play(effect: RemixVibrationEffect, onEnd?: () => void): void;
  stop(): void;
}

/** Android leaves the strength of a preset to the device, so it is a guess. */
const PRESETS: Record<string, VibrationStep[]> = {
  tick: [{ duration: 20, intensity: 0.4 }],
  click: [{ duration: 35, intensity: 0.7 }],
  heavyClick: [{ duration: 60, intensity: 1 }],
  doubleClick: [
    { duration: 35, intensity: 0.7 },
    { duration: 60, intensity: 0 },
    { duration: 35, intensity: 0.7 },
  ],
};

export function vibrationSteps(effect: RemixVibrationEffect): VibrationStep[] {
  if (effect.kind === "preset") return PRESETS[effect.preset];
  const segments = effect.kind === "pattern" ? effect.segments : [effect];
  return segments.map(({ duration, intensity = 1 }) => ({
    duration,
    intensity,
  }));
}

/** Converts steps to the alternating on and off times browsers understand. */
export function browserVibrationPattern(steps: VibrationStep[]): number[] {
  const pattern: number[] = [];
  let vibrating = false;
  for (const { duration, intensity } of steps) {
    const on = intensity > 0;
    if (on === vibrating && pattern.length > 0) {
      pattern[pattern.length - 1] += duration;
    } else {
      if (!on && pattern.length === 0) pattern.push(0);
      pattern.push(duration);
    }
    vibrating = on;
  }
  return pattern;
}

/**
 * Plays vibrations on devices that can and draws the requested intensity. The
 * highest one stays marked for a while so that short effects can be seen.
 * Vibrations of the project are audible while the sound option is on.
 */
export function installVibration(): DevVibration {
  const meter = document.querySelector<HTMLElement>("[data-vibration]")!;
  const bar = meter.querySelector<HTMLElement>("[data-vibration-level]")!;
  const mark = meter.querySelector<HTMLElement>("[data-vibration-peak]")!;
  const text = document.querySelector<HTMLElement>("[data-vibration-text]")!;
  const audible = document.querySelector<HTMLInputElement>(
    "[data-vibration-sound]",
  )!;
  const sound = createVibrationSound();
  let level = 0;
  let peak = 0;
  let name: string | undefined;
  let stepTimer: number | undefined;
  let peakTimer: number | undefined;
  let onPreviewEnd: (() => void) | undefined;

  function render(): void {
    bar.style.width = `${level * 100}%`;
    mark.style.left = `${peak * 100}%`;
    mark.hidden = peak === 0;
    meter.ariaValueNow = String(Math.round(level * 100));
    text.textContent =
      peak === 0 ? "꺼짐" : (name ?? `${Math.round(peak * 100)}%`);
  }

  function show(next: number): void {
    if (next >= peak) {
      window.clearTimeout(peakTimer);
      peak = next;
    } else if (level >= peak) {
      peakTimer = window.setTimeout(() => {
        peak = level;
        render();
      }, PEAK_HOLD);
    }
    level = next;
    render();
  }

  function finish(): void {
    show(0);
    const onEnd = onPreviewEnd;
    onPreviewEnd = undefined;
    onEnd?.();
  }

  function stop(): void {
    window.clearTimeout(stepTimer);
    navigator.vibrate?.(0);
    sound.stop();
    finish();
  }

  function play(effect: RemixVibrationEffect, onEnd?: () => void): void {
    stop();
    onPreviewEnd = onEnd;
    window.clearTimeout(peakTimer);
    peak = 0;
    name = effect.kind === "preset" ? effect.preset : undefined;

    const steps = vibrationSteps(effect);
    const pattern = browserVibrationPattern(steps);
    const repeat = effect.kind === "pattern" && effect.repeat === true;

    const start = (): void => {
      let end = performance.now();
      const run = (index: number): void => {
        const step = steps[index];
        if (!step) {
          if (repeat) start();
          else finish();
          return;
        }
        show(step.intensity);
        end += step.duration;
        stepTimer = window.setTimeout(
          () => run(index + 1),
          end - performance.now(),
        );
      };
      navigator.vibrate?.(pattern);
      if (onPreviewEnd || audible.checked) sound.play(steps, repeat);
      run(0);
    };
    start();
  }

  audible.checked = localStorage.getItem(SOUND_KEY) === "on";
  audible.onchange = () => {
    localStorage.setItem(SOUND_KEY, audible.checked ? "on" : "off");
    if (!audible.checked && !onPreviewEnd) sound.stop();
  };
  render();
  return { play, stop };
}
