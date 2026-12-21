import assert from "node:assert/strict";
import test from "node:test";

import { installScreen } from "../src/dev-runtime/screen.js";
import type { DeviceState } from "../src/dev-runtime/types.js";

function setup(t: test.TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const element = { checked: false, dataset: {}, setAttribute() {} };
  const document = Object.assign(new EventTarget(), {
    visibilityState: "visible",
    hasFocus: () => true,
    querySelector: () => ({ ...element }),
    querySelectorAll: () => [],
  });
  const window = Object.assign(new EventTarget(), {
    setTimeout: (callback: () => void, delay?: number) =>
      setTimeout(callback, delay),
  });
  const globals = { document, window, localStorage: { getItem: () => null } };
  Object.assign(globalThis, globals);
  t.after(() => {
    for (const name of Object.keys(globals)) {
      Reflect.deleteProperty(globalThis, name);
    }
  });
  const deviceState = { screenOn: true, screenHold: false } as DeviceState;
  const seen: string[] = [];
  const screen = installScreen({
    deviceState,
    emitLifecycle: ({ state }) => seen.push(state),
    emitPower: (type, { held }) => seen.push(held ? `${type} held` : type),
    emitStatus: () => seen.push("status"),
  });
  return { deviceState, screen, seen };
}

test("the screen reports each change once", (t) => {
  const { screen, seen } = setup(t);
  screen.setOn(true);
  assert.deepEqual(seen, []);
  screen.setOn(false);
  screen.setOn(false);
  assert.deepEqual(seen.splice(0), ["paused", "device:screen:off", "status"]);
  t.mock.timers.tick(1000);
  screen.setOn(true);
  assert.deepEqual(seen, ["device:screen:on", "status", "resumed", "status"]);
});

test("a held screen turns on again and marks both events", (t) => {
  const { deviceState, screen, seen } = setup(t);
  deviceState.screenHold = true;
  screen.setOn(false);
  t.mock.timers.tick(300);
  assert.equal(deviceState.screenOn, true);
  assert.deepEqual(
    seen.filter((event) => event.startsWith("device")),
    ["device:screen:off held", "device:screen:on held"],
  );
  seen.length = 0;
  deviceState.screenHold = false;
  screen.setOn(false);
  screen.setOn(true);
  assert.deepEqual(
    seen.filter((event) => event.startsWith("device")),
    ["device:screen:off", "device:screen:on"],
  );
});
