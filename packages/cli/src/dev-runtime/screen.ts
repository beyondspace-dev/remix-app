import type { RemixEventMap } from "@remixapp/sdk";

import type { DevWindowBridge } from "./input.js";
import { installScreenTimeout } from "./screen-timeout.js";
import type { DeviceState } from "./types.js";

export interface DevScreenOptions {
  deviceState: DeviceState;
  emitLifecycle(event: RemixEventMap["project:lifecycle"]): void;
  emitPower(
    type: "device:screen:on" | "device:screen:off",
    event: RemixEventMap["device:screen:on"],
  ): void;
  emitStatus(): void;
}

export interface DevScreen {
  /** Emulates the visibility of every new project frame. */
  attach: DevWindowBridge;
  isActive(): boolean;
  setActive(active: boolean): void;
  setOn(on: boolean): void;
  /** Starts the automatic screen-off time again. */
  restartTimeout(): void;
}

const HOLD_WAKE_DELAY_MS = 300;

/**
 * Simulates the power state of the device screen.
 *
 * The project receives the same signals in the same order as on an Android
 * device. The preview only becomes darker, so it can still be inspected.
 */
export function installScreen(options: DevScreenOptions): DevScreen {
  const { deviceState } = options;
  const buttons = document.querySelectorAll<HTMLButtonElement>(
    "[data-screen-power]",
  );
  const keys = document.querySelectorAll<HTMLButtonElement>("[data-remix-key]");
  const device = document.querySelector<HTMLElement>("[data-view-device]")!;

  const hasFocus = () =>
    document.visibilityState === "visible" && document.hasFocus();
  let active = hasFocus();
  let applied = deviceState.screenOn;
  let applying = false;
  let held = false;
  let setHidden: (hidden: boolean) => void = () => undefined;

  const setActive = (next: boolean) => {
    if (active === next) return;
    active = next;
    options.emitLifecycle({ state: active ? "resumed" : "paused" });
  };

  const render = () => {
    const on = deviceState.screenOn;
    for (const button of buttons) {
      const selected = (button.dataset.screenPower === "on") === on;
      button.setAttribute("aria-pressed", String(selected));
    }
    for (const key of keys) key.disabled = !on;
    device.inert = !on;
  };

  const turnOff = () => [
    () => setActive(false),
    () => setHidden(true),
    () => {
      held = deviceState.screenHold;
      options.emitPower("device:screen:off", { held });
    },
    options.emitStatus,
  ];
  const turnOn = () => [
    () => options.emitPower("device:screen:on", { held }),
    options.emitStatus,
    () => setActive(true),
    () => setHidden(false),
    options.emitStatus,
  ];

  const setOn = (on: boolean) => {
    deviceState.screenOn = on;
    if (applying) return;
    applying = true;
    while (applied !== deviceState.screenOn) {
      applied = deviceState.screenOn;
      render();
      for (const step of applied ? turnOn() : turnOff()) {
        try {
          step();
        } catch (error) {
          console.error(error);
        }
      }
    }
    applying = false;
    timeout.restart();

    if (!applied && deviceState.screenHold) {
      window.setTimeout(() => {
        if (deviceState.screenHold) setOn(true);
      }, HOLD_WAKE_DELAY_MS);
    }
  };

  const timeout = installScreenTimeout({
    deviceState,
    turnOff: () => setOn(false),
  });

  const update = () => {
    window.setTimeout(() => {
      if (deviceState.screenOn) setActive(hasFocus());
    });
  };
  const watchFocus: DevWindowBridge = (target) => {
    target.addEventListener("focus", update);
    target.addEventListener("blur", update);
  };

  watchFocus(window);
  document.addEventListener("visibilitychange", update);
  window.addEventListener("beforeunload", () => {
    options.emitLifecycle({ state: "destroyed" });
  });
  for (const button of buttons) {
    button.onclick = () => setOn(button.dataset.screenPower === "on");
  }
  render();

  return {
    attach(target) {
      watchFocus(target);
      timeout.watch(target);
      setHidden = emulateVisibility(target as Window & typeof globalThis);
      setHidden(!deviceState.screenOn);
    },
    isActive: () => active,
    setActive,
    setOn,
    restartTimeout: timeout.restart,
  };
}

/** Lets the frame report a hidden document and hold its animation frames. */
function emulateVisibility(
  target: Window & typeof globalThis,
): (hidden: boolean) => void {
  const { document } = target;
  const readHidden = Object.getOwnPropertyDescriptor(
    target.Document.prototype,
    "hidden",
  )!.get!;
  const request = target.requestAnimationFrame.bind(target);
  const cancel = target.cancelAnimationFrame.bind(target);
  const waiting = new Map<number, FrameRequestCallback>();
  const resumed = new Map<number, number>();
  let screenHidden = false;
  let nextHandle = -1;

  const isHidden = (): boolean => screenHidden || readHidden.call(document);

  Object.defineProperties(document, {
    hidden: { configurable: true, get: isHidden },
    visibilityState: {
      configurable: true,
      get: () => (isHidden() ? "hidden" : "visible"),
    },
  });
  target.addEventListener(
    "visibilitychange",
    (event) => {
      if (event.isTrusted && screenHidden) event.stopImmediatePropagation();
    },
    true,
  );

  target.requestAnimationFrame = (callback) => {
    if (!screenHidden) return request(callback);
    waiting.set(nextHandle, callback);
    return nextHandle--;
  };
  target.cancelAnimationFrame = (handle) => {
    if (!waiting.delete(handle)) cancel(resumed.get(handle) ?? handle);
  };

  return (hidden) => {
    const before = isHidden();
    screenHidden = hidden;
    if (!hidden) {
      for (const [handle, callback] of waiting) {
        resumed.set(
          handle,
          request((time) => {
            resumed.delete(handle);
            callback(time);
          }),
        );
      }
      waiting.clear();
    }
    if (before !== isHidden()) {
      document.dispatchEvent(
        new target.Event("visibilitychange", { bubbles: true }),
      );
    }
  };
}
