import { RemixCore } from "@remixapp/core";
import {
  LazyStatusChannel,
  type ProjectViewport,
  type SubscriptionScope,
} from "@remixapp/runtime";
import type {
  RemixBatteryStatus,
  RemixKeyboardStatus,
  RemixNetworkStatus,
  RemixScreenStatus,
} from "@remixapp/sdk";

import { listenNative } from "./native-listener.js";

export interface ProjectStatusContext {
  battery: LazyStatusChannel<RemixBatteryStatus>;
  network: LazyStatusChannel<RemixNetworkStatus>;
  screen: LazyStatusChannel<RemixScreenStatus>;
}

export function createStatusContext(
  subscriptions: SubscriptionScope,
): ProjectStatusContext {
  return {
    battery: new LazyStatusChannel<RemixBatteryStatus>(subscriptions, {
      get: () => RemixCore.getBatteryStatus(),
      start: () => RemixCore.startBatteryStatusUpdates(),
      stop: () => RemixCore.stopBatteryStatusUpdates(),
      listen: (listener) =>
        listenNative(
          (target) => RemixCore.addListener("device:status:battery", target),
          listener,
        ),
    }),
    network: new LazyStatusChannel<RemixNetworkStatus>(subscriptions, {
      get: () => RemixCore.getNetworkStatus(),
      start: () => RemixCore.startNetworkStatusUpdates(),
      stop: () => RemixCore.stopNetworkStatusUpdates(),
      listen: (listener) =>
        listenNative(
          (target) => RemixCore.addListener("device:status:network", target),
          listener,
        ),
    }),
    screen: new LazyStatusChannel<RemixScreenStatus>(subscriptions, {
      get: () => RemixCore.getScreenStatus(),
      start: () => RemixCore.startScreenStatusUpdates(),
      stop: () => RemixCore.stopScreenStatusUpdates(),
      listen: (listener) =>
        listenNative(
          (target) => RemixCore.addListener("device:status:screen", target),
          listener,
        ),
    }),
  };
}

export function createKeyboardContext(
  subscriptions: SubscriptionScope,
  viewport: ProjectViewport,
): LazyStatusChannel<RemixKeyboardStatus> {
  return new LazyStatusChannel<RemixKeyboardStatus>(subscriptions, {
    get: async () =>
      viewport.toProjectKeyboard(await RemixCore.getKeyboardStatus()),
    start: () => RemixCore.startKeyboardStatusUpdates(),
    stop: () => RemixCore.stopKeyboardStatusUpdates(),
    listen: (listener) =>
      listenNative<RemixKeyboardStatus>(
        (target) => RemixCore.addListener("device:status:keyboard", target),
        (status) => listener(viewport.toProjectKeyboard(status)),
      ),
  });
}
