import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import { installScreenTimeout } from "../src/dev-runtime/screen-timeout.js";
import type { DeviceState } from "../src/dev-runtime/types.js";

function setup(t: TestContext, saved?: string) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const storage = new Map(saved ? [["remix:dev:screen-timeout", saved]] : []);
  const toggle = { checked: false, onchange: () => {} };
  const text = { textContent: "" };
  Object.assign(globalThis, {
    document: {
      querySelector: (selector: string) =>
        selector === "[data-screen-timeout]" ? toggle : text,
    },
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "document");
    Reflect.deleteProperty(globalThis, "localStorage");
  });
  const deviceState = {
    screenOn: true,
    keepScreenOn: false,
    screenHold: false,
    screenTimeout: 5000,
  } as DeviceState;
  const result = { off: 0 };
  const timeout = installScreenTimeout({
    deviceState,
    turnOff() {
      result.off += 1;
      deviceState.screenOn = false;
      timeout.restart();
    },
  });
  return { deviceState, result, storage, text, timeout, toggle };
}

test("the screen stays on until the option is turned on", (t) => {
  const { result, storage, text, toggle } = setup(t);
  t.mock.timers.tick(60_000);
  assert.equal(result.off, 0);
  assert.equal(text.textContent, "5초");

  toggle.checked = true;
  toggle.onchange();
  assert.equal(storage.get("remix:dev:screen-timeout"), "true");
  t.mock.timers.tick(4999);
  assert.equal(result.off, 0);
  t.mock.timers.tick(1);
  assert.equal(result.off, 1);
  t.mock.timers.tick(60_000);
  assert.equal(result.off, 1);
});

test("touches and keys in the project start the time again, hovering does not", (t) => {
  const { result, timeout } = setup(t, "true");
  const frame = new EventTarget();
  timeout.watch(frame as Window);
  const send = (type: string, buttons = 0) =>
    frame.dispatchEvent(Object.assign(new Event(type), { buttons }));

  for (const [type, buttons] of [["pointerdown"], ["pointermove", 1], ["keydown"]] as const) {
    t.mock.timers.tick(4000);
    send(type, buttons);
  }
  t.mock.timers.tick(4000);
  send("pointermove");
  assert.equal(result.off, 0);
  t.mock.timers.tick(1000);
  assert.equal(result.off, 1);
});

test("a kept screen or a missing time never turns the screen off", (t) => {
  const { deviceState, result, text, timeout } = setup(t, "true");
  deviceState.screenHold = true;
  timeout.restart();
  t.mock.timers.tick(60_000);
  assert.equal(text.textContent, "켜짐 유지 중");
  deviceState.screenHold = false;
  deviceState.screenTimeout = undefined;
  timeout.restart();
  t.mock.timers.tick(60_000);
  assert.equal(text.textContent, "시간 설정 없음");
  assert.equal(result.off, 0);
  deviceState.screenTimeout = 2000;
  timeout.restart();
  t.mock.timers.tick(2000);
  assert.equal(result.off, 1);
});
