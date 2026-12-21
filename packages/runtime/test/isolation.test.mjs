import assert from "node:assert/strict";
import { test } from "node:test";

import {
  EventBus,
  SubscriptionScope,
  guardProjectContext,
} from "../src/index.ts";

function createContext(calls, events) {
  const record =
    (name, result) =>
    async (...args) => {
      calls.push([name, ...args]);
      return result;
    };
  const note =
    (name) =>
    (...args) => {
      calls.push([name, ...args]);
    };
  class StatusChannel {
    constructor(name) {
      this.name = name;
    }
    async get() {
      calls.push([this.name]);
      return { name: this.name };
    }
  }

  return {
    lifecycle: {},
    constants: {},
    project: { name: "test", reset: record("project.reset") },
    audio: {
      preload: record("audio.preload"),
      play: record("audio.play"),
      unload: note("audio.unload"),
      stop: note("audio.stop"),
      stopAll: note("audio.stopAll"),
    },
    images: {
      preload: record("images.preload"),
      unload: note("images.unload"),
    },
    device: {
      camera: { attach: record("camera.attach") },
      screen: {
        keepAwake: note("keepAwake"),
        wake: record("wake"),
        setKeepOn: record("setKeepOn"),
        setAutoBrightness: record("setAutoBrightness"),
        setBrightness: record("setBrightness"),
        setOrientation: record("setOrientation"),
        setTimeout: record("setTimeout"),
      },
      status: {
        battery: new StatusChannel("battery"),
        network: new StatusChannel("network"),
        screen: new StatusChannel("screen"),
      },
      keyboard: new StatusChannel("keyboard"),
      input: {
        captureBack: record("captureBack"),
        captureKeys: record("captureKeys"),
      },
      audio: { getVolume: record("getVolume", 0.5), setVolume: record("setVolume") },
      vibration: {
        play: record("play"),
        trigger: record("trigger"),
        stop: record("stop"),
      },
    },
    events,
    mqtt: { getStatus: record("getStatus"), publish: record("publish") },
    host: {
      panel: {
        buttons: { set: note("buttons.set"), clear: note("buttons.clear") },
        status: {
          set: note("status.set"),
          setText: note("status.setText"),
          remove: note("status.remove"),
          clear: note("status.clear"),
        },
      },
    },
  };
}

function setup() {
  const calls = [];
  const reports = [];
  const scope = new SubscriptionScope();
  const events = new EventBus(scope);
  const context = guardProjectContext(
    createContext(calls, events),
    scope.revoked,
    (path) => reports.push(path),
  );
  return { calls, reports, scope, events, context };
}

test("a mounted project reaches every Host capability unchanged", async () => {
  const { calls, reports, context } = setup();

  await context.device.screen.setBrightness(0.4);
  assert.equal(await context.device.audio.getVolume(), 0.5);
  assert.deepEqual(await context.device.status.battery.get(), {
    name: "battery",
  });
  assert.deepEqual(await context.device.keyboard.get(), { name: "keyboard" });
  context.host.panel.status.setText("id", "text");

  assert.deepEqual(calls, [
    ["setBrightness", 0.4],
    ["getVolume"],
    ["battery"],
    ["keyboard"],
    ["status.setText", "id", "text"],
  ]);
  assert.deepEqual(reports, []);
});

test("unmount may still use the context after the lifecycle signal aborts", async () => {
  const { calls, reports, scope, context } = setup();

  scope.abort();
  await context.device.vibration.stop();

  assert.deepEqual(calls, [["stop"]]);
  assert.deepEqual(reports, []);
});

test("late calls never reach the Host and are reported once per path", async () => {
  const { calls, reports, scope, context } = setup();
  const unhandled = [];
  const onUnhandled = (error) => unhandled.push(error);
  process.on("unhandledRejection", onUnhandled);

  await scope.clear();
  void context.mqtt.publish("main", "topic", "late");
  void context.mqtt.publish("main", "topic", "later");
  void context.audio.play("late.wav");
  void context.images.preload("late.png");
  void context.device.camera.attach({});
  context.device.screen.keepAwake()();
  context.host.panel.buttons.set([]);
  context.events.on("device:key", () => assert.fail("late listener"))();
  await assert.rejects(context.project.reset(), { name: "AbortError" });
  await assert.rejects(context.device.status.screen.get(), {
    name: "AbortError",
  });
  await new Promise((resolve) => setTimeout(resolve, 10));
  process.off("unhandledRejection", onUnhandled);

  assert.deepEqual(calls, []);
  assert.deepEqual(unhandled, []);
  assert.deepEqual(reports, [
    "mqtt.publish",
    "audio.play",
    "images.preload",
    "device.camera.attach",
    "device.screen.keepAwake",
    "host.panel.buttons.set",
    "events.on",
    "project.reset",
    "device.status.screen.get",
  ]);
});

test("events stop at abort for both local and source listeners", () => {
  const scope = new SubscriptionScope();
  const events = new EventBus(scope);
  const received = [];
  let emitSource;
  events.bindSource("device:status:battery", {
    on(listener) {
      emitSource = listener;
      return () => undefined;
    },
  });
  events.on("device:key", (event) => received.push(event.key));
  events.on("device:status:battery", (event) => received.push(event.level));

  events.emit("device:key", { key: "BACK", action: "down" });
  emitSource({ level: 1 });
  scope.abort();
  events.emit("device:key", { key: "HOME", action: "down" });
  emitSource({ level: 0 });

  assert.deepEqual(received, ["BACK", 1]);
});

test("resources registered after the scope was cleared are released at once", async () => {
  const scope = new SubscriptionScope();
  let released = 0;

  await scope.clear();
  scope.add(() => {
    released += 1;
  });
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.equal(released, 1);
});
