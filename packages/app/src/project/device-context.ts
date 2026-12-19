import { RemixCore } from "@remixapp/core";
import {
  createCameraContext,
  createScreenHold,
  type ProjectViewport,
} from "@remixapp/runtime";
import type { RemixAppContext } from "@remixapp/sdk";
import type { ProjectActionClient } from "./action-client.js";

export function createDeviceContext(
  actions: ProjectActionClient,
  signal: AbortSignal,
  status: RemixAppContext["device"]["status"],
  keyboard: RemixAppContext["device"]["keyboard"],
  viewport: ProjectViewport,
): RemixAppContext["device"] {
  return {
    screen: {
      getPixelRatio: viewport.getPixelRatio,
      wake: () => actions.invoke("device.screen.wake"),
      keepAwake: createScreenHold(signal, (enabled) =>
        RemixCore.setScreenHold({ enabled }),
      ),
      setKeepOn: (enabled) =>
        actions.invoke("device.screen.setKeepOn", { enabled }),
      setAutoBrightness: (enabled) =>
        actions.invoke("device.screen.setAutoBrightness", { enabled }),
      setBrightness: (brightness) =>
        actions.invoke("device.screen.setBrightness", { brightness }),
      setOrientation: (orientation) =>
        actions.invoke("device.screen.setOrientation", { orientation }),
      setTimeout: (timeout) =>
        actions.invoke("device.screen.setTimeout", { timeout: timeout ?? null }),
    },
    status,
    keyboard,
    input: {
      captureBack: (enabled) =>
        actions.invoke("device.input.captureBack", { enabled }),
      captureKeys: (keys) =>
        actions.invoke("device.input.captureKeys", { keys }),
    },
    audio: {
      getVolume: async () => {
        const result = await RemixCore.getMediaVolume();
        return result.volume;
      },
      setVolume: (volume) =>
        actions.invoke("device.audio.setVolume", { volume }),
    },
    vibration: {
      play: (effect) => actions.invoke("device.vibration.play", effect),
      trigger: (duration, intensity = 1) =>
        actions.invoke("device.vibration.play", {
          kind: "oneShot",
          duration,
          intensity,
        }),
      stop: () => actions.invoke("device.vibration.stop"),
    },
    camera: createCameraContext(
      signal,
      async () => (await RemixCore.getCameras()).cameras,
    ),
  };
}
