import type { VibrationStep } from "./vibration.js";

const FREQUENCY = 160;
const VOLUME = 0.3;
const SMOOTHING = 0.003;

export interface VibrationSound {
  /** Plays the steps once. A repeated pattern keeps its last level. */
  play(steps: VibrationStep[], repeat: boolean): void;
  stop(): void;
}

/** Turns vibrations into a buzz, because most computers cannot vibrate. */
export function createVibrationSound(): VibrationSound {
  let output: GainNode | undefined;

  function create(): GainNode {
    const context = new AudioContext();
    const buzz = new OscillatorNode(context, {
      type: "sawtooth",
      frequency: FREQUENCY,
    });
    const filter = new BiquadFilterNode(context, {
      type: "lowpass",
      frequency: FREQUENCY * 6,
    });
    const gain = new GainNode(context, { gain: 0 });
    buzz.connect(filter).connect(gain).connect(context.destination);
    buzz.start();
    return gain;
  }

  return {
    play(steps, repeat) {
      if (!navigator.userActivation?.hasBeenActive) return;
      output ??= create();
      const { context, gain } = output;
      if (context.state === "suspended") {
        void (context as AudioContext).resume();
      }

      let time = context.currentTime;
      gain.cancelScheduledValues(time);
      for (const { duration, intensity } of steps) {
        gain.setTargetAtTime(intensity * VOLUME, time, SMOOTHING);
        time += duration / 1000;
      }
      if (!repeat) gain.setTargetAtTime(0, time, SMOOTHING);
    },
    stop() {
      if (!output) return;
      const { context, gain } = output;
      gain.cancelScheduledValues(context.currentTime);
      gain.setTargetAtTime(0, context.currentTime, SMOOTHING);
    },
  };
}
