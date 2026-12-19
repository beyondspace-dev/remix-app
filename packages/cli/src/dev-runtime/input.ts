import type { RemixEventMap, RemixKey, RemixKeyEvent } from "@remixapp/sdk";

import type { DeviceState } from "./types.js";

export interface DevInputBridgeOptions {
  deviceState: DeviceState;
  emitKey(event: RemixKeyEvent): void;
}

export interface DevLifecycleBridgeOptions {
  emitLifecycle(event: RemixEventMap["project:lifecycle"]): void;
}

export interface DevControlBridgeOptions {
  emitKey(event: RemixKeyEvent): void;
  emitLifecycle(event: RemixEventMap["project:lifecycle"]): void;
  resetProject(): void;
  setStatus(status: string): void;
}

export type DevWindowBridge = (target: Window) => void;

/** Returns a bridge that also has to be attached to every new project frame. */
export function installKeyboardBridge(
  options: DevInputBridgeOptions,
): DevWindowBridge {
  const activeKeys = new Set<RemixKey>();

  const onKeyDown = (event: KeyboardEvent) => {
    if(event.target instanceof HTMLElement && event.target.closest(".remix-dev-panel")) return;
    const key = keyboardKey(event);

    if (!key || !shouldCaptureKey(key, options.deviceState)) {
      return;
    }

    event.preventDefault();
    if (activeKeys.has(key)) {
      return;
    }

    activeKeys.add(key);
    options.emitKey({
      key,
      action: "down",
    });
  };

  const onKeyUp = (event: KeyboardEvent) => {
    const key = keyboardKey(event);

    if (!key || !shouldCaptureKey(key, options.deviceState)) {
      return;
    }

    event.preventDefault();
    activeKeys.delete(key);
    options.emitKey({ key, action: "up" });
  };

  const attach: DevWindowBridge = (target) => {
    target.addEventListener("keydown", onKeyDown);
    target.addEventListener("keyup", onKeyUp);
  };
  attach(window);

  window.history.replaceState({ remixDev: true }, "", window.location.href);
  window.history.pushState(
    { remixDevBackTrap: true },
    "",
    window.location.href,
  );
  window.addEventListener("popstate", () => {
    if (options.deviceState.captureBack) {
      options.emitKey({ key: "BACK", action: "down" });
      options.emitKey({ key: "BACK", action: "up" });
      window.history.pushState(
        { remixDevBackTrap: true },
        "",
        window.location.href,
      );
    }
  });

  return attach;
}

/** Returns a bridge that also has to be attached to every new project frame. */
export function installLifecycleBridge(
  options: DevLifecycleBridgeOptions,
): DevWindowBridge {
  const isActive = () =>
    document.visibilityState === "visible" && document.hasFocus();
  let active = isActive();

  const update = () => {
    window.setTimeout(() => {
      if (active === isActive()) return;
      active = !active;
      options.emitLifecycle({ state: active ? "resumed" : "paused" });
    });
  };

  const attach: DevWindowBridge = (target) => {
    target.addEventListener("focus", update);
    target.addEventListener("blur", update);
  };
  attach(window);
  document.addEventListener("visibilitychange", update);

  window.addEventListener("beforeunload", () => {
    options.emitLifecycle({ state: "destroyed" });
  });

  return attach;
}

export function installDevControls(options: DevControlBridgeOptions): void {
  document
    .querySelectorAll<HTMLButtonElement>("[data-remix-key]")
    .forEach((button) => {
      button.addEventListener("click", () => {
        const key = button.dataset.remixKey as RemixKey;
        options.emitKey({ key, action: "down" });
        options.emitKey({ key, action: "up" });
      });
    });

  document
    .querySelectorAll<HTMLButtonElement>("[data-remix-lifecycle]")
    .forEach((button) => {
      button.addEventListener("click", () => {
        const state = button.dataset
          .remixLifecycle as RemixEventMap["project:lifecycle"]["state"];
        options.emitLifecycle({ state });
        options.setStatus(`lifecycle ${state}`);
      });
    });

  document
    .querySelector<HTMLButtonElement>("[data-remix-reset]")
    ?.addEventListener("click", () => {
      options.resetProject();
    });
}

function keyboardKey(event: KeyboardEvent): RemixKey | undefined {
  if (
    event.key === "Escape" ||
    event.key === "Backspace" ||
    event.key === "BrowserBack"
  ) {
    return "BACK";
  }

  if (event.key === "AudioVolumeUp" || event.key === "=" || event.key === "+") {
    return "VOLUME_UP";
  }

  if (
    event.key === "AudioVolumeDown" ||
    event.key === "-" ||
    event.key === "_"
  ) {
    return "VOLUME_DOWN";
  }

  if (event.key === "Home") {
    return "HOME";
  }

  if (event.key === "ContextMenu") {
    return "MENU";
  }

  if (event.key === "Power") {
    return "POWER";
  }

  return undefined;
}

function shouldCaptureKey(key: RemixKey, deviceState: DeviceState): boolean {
  if (key === "BACK") {
    return deviceState.captureBack || deviceState.capturedKeys.has(key);
  }

  return deviceState.capturedKeys.has(key);
}
