import type { RemixFlowScope } from "@remixapp/sdk";

export type LateCallReporter = (path: string, error: Error) => void;

/**
 * Revokes Host capabilities held by project code after its cleanup finished.
 *
 * Late asynchronous calls reject with `AbortError` so stale flows stop there.
 * Late synchronous calls do nothing. Each path is reported once per mount.
 */
export function guardProjectContext<Context extends RemixFlowScope>(
  context: Context,
  revoked: AbortSignal,
  report: LateCallReporter,
  reason = "the project stopped",
): Context {
  const reported = new Set<string>();

  function late(path: string): Error {
    const error = new DOMException(
      `context.${path} was called after ${reason}`,
      "AbortError",
    );
    if (!reported.has(path)) {
      reported.add(path);
      report(path, error);
    }
    return error;
  }

  function call<Args extends unknown[], Result>(
    path: string,
    method: (...args: Args) => Promise<Result>,
  ): (...args: Args) => Promise<Result> {
    return (...args) => {
      if (!revoked.aborted) return method(...args);
      const rejection = Promise.reject<Result>(late(path));
      rejection.catch(() => undefined);
      return rejection;
    };
  }

  function run<Args extends unknown[]>(
    path: string,
    method: (...args: Args) => void,
  ): (...args: Args) => void {
    return (...args) => {
      if (revoked.aborted) late(path);
      else method(...args);
    };
  }

  const { audio: sounds, device, events, host, images, mqtt, project } =
    context;
  const { screen, status, keyboard, input, audio, vibration, camera } = device;
  const { buttons, status: panelStatus } = host.panel;

  return {
    ...context,
    project: { ...project, reset: call("project.reset", project.reset) },
    audio: {
      preload: call("audio.preload", sounds.preload),
      play: call("audio.play", sounds.play),
      unload: sounds.unload,
      stop: sounds.stop,
      stopAll: sounds.stopAll,
    },
    images: {
      preload: call("images.preload", images.preload),
      unload: images.unload,
    },
    device: {
      screen: {
        keepAwake() {
          if (!revoked.aborted) return screen.keepAwake();
          late("device.screen.keepAwake");
          return () => undefined;
        },
        getPixelRatio: screen.getPixelRatio,
        wake: call("device.screen.wake", screen.wake),
        setKeepOn: call("device.screen.setKeepOn", screen.setKeepOn),
        setAutoBrightness: call(
          "device.screen.setAutoBrightness",
          screen.setAutoBrightness,
        ),
        setBrightness: call(
          "device.screen.setBrightness",
          screen.setBrightness,
        ),
        setOrientation: call(
          "device.screen.setOrientation",
          screen.setOrientation,
        ),
        setTimeout: call("device.screen.setTimeout", screen.setTimeout),
      },
      status: {
        battery: {
          get: call("device.status.battery.get", () => status.battery.get()),
        },
        network: {
          get: call("device.status.network.get", () => status.network.get()),
        },
        screen: {
          get: call("device.status.screen.get", () => status.screen.get()),
        },
      },
      keyboard: { get: call("device.keyboard.get", () => keyboard.get()) },
      input: {
        captureBack: call("device.input.captureBack", input.captureBack),
        captureKeys: call("device.input.captureKeys", input.captureKeys),
      },
      audio: {
        getVolume: call("device.audio.getVolume", audio.getVolume),
        setVolume: call("device.audio.setVolume", audio.setVolume),
      },
      vibration: {
        play: call("device.vibration.play", vibration.play),
        trigger: call("device.vibration.trigger", vibration.trigger),
        stop: call("device.vibration.stop", vibration.stop),
      },
      camera: {
        list: call("device.camera.list", camera.list),
        attach: call("device.camera.attach", camera.attach),
      },
    },
    events: {
      on(type, listener) {
        if (!revoked.aborted) return events.on(type, listener);
        late("events.on");
        return () => undefined;
      },
    },
    mqtt: {
      getStatus: call("mqtt.getStatus", mqtt.getStatus),
      publish: call("mqtt.publish", mqtt.publish),
    },
    host: {
      panel: {
        buttons: {
          set: run("host.panel.buttons.set", buttons.set),
          clear: run("host.panel.buttons.clear", buttons.clear),
        },
        status: {
          set: run("host.panel.status.set", panelStatus.set),
          setText: run("host.panel.status.setText", panelStatus.setText),
          remove: run("host.panel.status.remove", panelStatus.remove),
          clear: run("host.panel.status.clear", panelStatus.clear),
        },
      },
    },
  };
}
