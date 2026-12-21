import type { DevWindowBridge } from "./input.js";
import type { DeviceState } from "./types.js";

const STORAGE_KEY = "remix:dev:screen-timeout";
const MIN_TIMEOUT_MS = 1000;

export interface ScreenTimeoutOptions {
  deviceState: DeviceState;
  turnOff(): void;
}

export interface ScreenTimeout {
  /** Counts touches and key presses inside a project frame as activity. */
  watch: DevWindowBridge;
  /** Starts counting again. Call it on activity or when the state changes. */
  restart(): void;
}

/**
 * Turns the simulated screen off after the configured time without activity.
 *
 * It only runs while its checkbox is on, so the preview stays visible by
 * default while a developer looks at something else.
 */
export function installScreenTimeout(
  options: ScreenTimeoutOptions,
): ScreenTimeout {
  const { deviceState } = options;
  const toggle = document.querySelector<HTMLInputElement>(
    "[data-screen-timeout]",
  )!;
  const text = document.querySelector<HTMLElement>(
    "[data-screen-timeout-text]",
  )!;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const restart = () => {
    clearTimeout(timer);
    const { screenTimeout, screenOn } = deviceState;
    const kept = deviceState.keepScreenOn || deviceState.screenHold;
    text.textContent = kept
      ? "켜짐 유지 중"
      : screenTimeout === undefined
        ? "시간 설정 없음"
        : `${screenTimeout / 1000}초`;
    if (!toggle.checked || !screenOn || kept || screenTimeout === undefined) {
      return;
    }
    timer = setTimeout(options.turnOff, Math.max(screenTimeout, MIN_TIMEOUT_MS));
  };

  toggle.checked = localStorage.getItem(STORAGE_KEY) === "true";
  toggle.onchange = () => {
    localStorage.setItem(STORAGE_KEY, String(toggle.checked));
    restart();
  };
  restart();

  return {
    restart,
    watch(target) {
      const listen = (type: string, listener: (event: Event) => void) =>
        target.addEventListener(type, listener, {
          capture: true,
          passive: true,
        });
      for (const type of ["pointerdown", "pointerup", "keydown", "wheel"]) {
        listen(type, restart);
      }
      listen("pointermove", (event) => {
        if ((event as PointerEvent).buttons !== 0) restart();
      });
      listen("touchmove", restart);
    },
  };
}
