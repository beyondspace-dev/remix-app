import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { ProjectViewport } from "../src/index.ts";

let observers;

beforeEach(() => {
  observers = new Set();
  globalThis.window = { devicePixelRatio: 2.5 };
  globalThis.getComputedStyle = ({ size }) => ({
    width: `${size.width}px`,
    height: `${size.height}px`,
  });
  globalThis.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
    }
    observe() {
      observers.add(this);
    }
    disconnect() {
      observers.delete(this);
    }
  };
});

afterEach(() => {
  delete globalThis.window;
  delete globalThis.getComputedStyle;
  delete globalThis.ResizeObserver;
});

function createHost(width, height) {
  const size = { width, height };
  return { size, style: {}, clientWidth: width };
}

test("a project without a design width uses the Host pixels", () => {
  const host = createHost(412, 915);
  const viewport = new ProjectViewport(host);
  const element = { style: {} };
  viewport.fit(element)();
  assert.deepEqual(element.style, {});
  assert.deepEqual(host.style, {});
  assert.equal(observers.size, 0);
  assert.equal(viewport.getPixelRatio(), 2.5);
  assert.deepEqual(viewport.toProjectKeyboard({ visible: true, height: 300 }), {
    visible: true,
    height: 300,
  });
});

test("a design width scales the project and follows the Host size", () => {
  const host = createHost(450, 900);
  const viewport = new ProjectViewport(host, 360);
  const element = { style: {} };
  const release = viewport.fit(element);
  assert.equal(element.style.width, "360px");
  assert.equal(element.style.height, "720px");
  assert.equal(element.style.transform, "scale(1.25)");
  assert.equal(host.style.overflow, "hidden");
  assert.equal(viewport.getPixelRatio(), 3.125);
  assert.equal(
    viewport.toProjectKeyboard({ visible: true, height: 300 }).height,
    240,
  );

  host.size.height = 600;
  for (const observer of observers) observer.callback();
  assert.equal(element.style.height, "480px");

  release();
  assert.equal(observers.size, 0);
  assert.equal(host.style.overflow, "");
});

test("a Host area without a size does not break the scale", () => {
  const viewport = new ProjectViewport(createHost(0, 0), 360);
  assert.equal(viewport.scale, 1);
});
