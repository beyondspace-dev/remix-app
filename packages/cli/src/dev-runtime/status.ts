import type {
  RemixBatteryStatus,
  RemixKeyboardStatus,
  RemixNetworkStatus,
  RemixScreenStatus,
} from "@remixapp/sdk";
import {
  createMemoryStatusChannel,
  type ProjectViewport,
  type RuntimeWritableStatus,
  type SubscriptionScope,
} from "@remixapp/runtime";

import type { DeviceState } from "./types.js";

export interface DevStatusContext {
  simulated:{battery:RemixBatteryStatus;network:RemixNetworkStatus};
  battery: RuntimeWritableStatus<RemixBatteryStatus>;
  network: RuntimeWritableStatus<RemixNetworkStatus>;
  screen: RuntimeWritableStatus<RemixScreenStatus>;
}

export type DevKeyboardContext = RuntimeWritableStatus<RemixKeyboardStatus>;

export function createStatusContext(
  subscriptions: SubscriptionScope,
  deviceState: DeviceState,
): DevStatusContext {
  const simulated:DevStatusContext["simulated"]={battery:{level:1,charging:true},network:{connected:navigator.onLine,type:navigator.onLine?"wifi":"none"}};
  return {
    simulated,
    battery: createMemoryStatusChannel<RemixBatteryStatus>(
      subscriptions,
      () => ({...simulated.battery}),
    ),
    network: createMemoryStatusChannel<RemixNetworkStatus>(
      subscriptions,
      () => ({...simulated.network}),
    ),
    screen: createMemoryStatusChannel<RemixScreenStatus>(subscriptions, () => ({
      interactive:
        deviceState.screenOn && document.visibilityState === "visible",
      keepOn: deviceState.keepScreenOn || deviceState.screenHold,
      autoBrightness: deviceState.autoBrightness,
      brightness: deviceState.brightness,
      timeout: deviceState.screenTimeout,
      orientation: deviceState.orientation,
    })),
  };
}

export function createKeyboardContext(
  subscriptions: SubscriptionScope,
  viewport: ProjectViewport,
): DevKeyboardContext {
  return createMemoryStatusChannel<RemixKeyboardStatus>(subscriptions, () => {
    const visible = window.visualViewport;
    const height = visible
      ? Math.max(0, window.innerHeight - visible.height - visible.offsetTop)
      : 0;

    return viewport.toProjectKeyboard({ visible: height > 0, height });
  });
}
