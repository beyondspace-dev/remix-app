import assert from "node:assert/strict";
import test from "node:test";
import {
  layoutDevice,
  type DeviceViewState,
} from "../src/dev-runtime/device-view.js";
import { installTouchMode } from "../src/dev-runtime/touch.js";

const phone: DeviceViewState = {
  width: 360,
  height: 800,
  fill: false,
  zoom: "fit",
};

test("fit preserves CSS dimensions, swaps on rotation and never enlarges", () => {
  const area = { width: 600, height: 400 };
  assert.deepEqual(layoutDevice(phone, false, area), {
    width: 360,
    height: 800,
    scale: 0.5,
  });
  assert.deepEqual(layoutDevice(phone, true, area), {
    width: 800,
    height: 360,
    scale: 0.75,
  });
  assert.equal(
    layoutDevice(phone, false, { width: 900, height: 1200 }).scale,
    1,
  );
});

test("fixed zoom can overflow and fill uses the available area at 1:1", () => {
  const area = { width: 320, height: 480 };
  const zoomed = { ...phone, zoom: 1.5 };
  assert.equal(layoutDevice(zoomed, false, area).scale, 1.5);
  assert.deepEqual(layoutDevice({ ...zoomed, fill: true }, true, area), {
    ...area,
    scale: 1,
  });
});

test("only a bound window can change touch mode and a pointer change restarts the project", (t) => {
  const toggle = { checked: false, disabled: false, onchange: () => {} };
  const hint = { hidden: false };
  const coarse = Object.assign(new EventTarget(), { matches: false });
  const calls: string[] = [];
  const globals = ["document", "matchMedia", "__remixDevTouch"];
  for (const key of globals) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  Object.assign(globalThis, {
    document: {
      querySelector: (s: string) => (s === "[data-touch]" ? toggle : hint),
    },
    matchMedia: () => coarse,
  });
  const restart = () => calls.push("restart");
  installTouchMode(restart);
  assert.equal(toggle.disabled, true);
  assert.equal(hint.hidden, false);
  Reflect.set(globalThis, "__remixDevTouch", (value: string) =>
    calls.push(value),
  );
  installTouchMode(restart);
  assert.equal(toggle.disabled, false);
  assert.equal(hint.hidden, true);
  toggle.checked = true;
  toggle.onchange();
  assert.deepEqual(calls, ["true"]);
  coarse.matches = true;
  coarse.dispatchEvent(new Event("change"));
  assert.deepEqual(calls, ["true", "restart"]);
});
