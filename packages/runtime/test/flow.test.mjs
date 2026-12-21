import assert from "node:assert/strict";
import { test } from "node:test";

import { REMIX_CREATE_SCOPE } from "@remixapp/sdk";
import {
  EventBus,
  SubscriptionScope,
  createScreenHold,
  guardProjectContext,
  withFlows,
} from "../src/index.ts";

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

function setup({ mounted = true } = {}) {
  const calls = [];
  const holds = [];
  const commands = new Map();
  const sessionListeners = new Set();
  const updates = [];
  let brightness = 0.8;
  const subscriptions = new SubscriptionScope();
  const events = new EventBus(subscriptions);
  const record =
    (name) =>
    async (...args) => {
      calls.push([name, ...args]);
    };
  const hold = createScreenHold(subscriptions.lifecycle.signal, async (on) => {
    holds.push(on);
  });
  const context = withFlows(
    {
      lifecycle: subscriptions.lifecycle,
      constants: {},
      project: { name: "test", reset: record("reset") },
      resources: { url: (path) => path },
      audio: {},
      images: {},
      storage: {},
      session: {
        get id() {
          return "s1";
        },
        on(_event, listener) {
          sessionListeners.add(listener);
          return () => sessionListeners.delete(listener);
        },
      },
      manager: {
        commands: {
          register(type, command) {
            if (commands.has(type)) throw Error("duplicate command");
            commands.set(type, command);
            return () => commands.delete(type);
          },
        },
      },
      device: {
        audio: {},
        camera: {},
        input: {},
        keyboard: {},
        screen: {
          keepAwake: hold,
          setBrightness: async (value) => {
            brightness = value;
          },
        },
        status: {
          battery: {},
          network: {},
          screen: { get: async () => ({ brightness }) },
        },
        vibration: {
          play: record("vibrate"),
          trigger: record("trigger"),
          stop: record("vibrate.stop"),
        },
      },
      events,
      mqtt: { getStatus: record("getStatus"), publish: record("publish") },
      host: { panel: { buttons: {}, status: {} } },
    },
    subscriptions,
    (operator) => updates.push(operator),
  );
  if (mounted) events.emit("project:lifecycle", { state: "mounted" });
  return {
    calls,
    commands,
    context,
    events,
    holds,
    sessionListeners,
    subscriptions,
    updates,
    brightness: () => brightness,
  };
}

test("a flow enters one state at a time and skips the ones in between", async () => {
  const { context } = setup();
  const entered = [];
  const enter = (name) => ({ enter: () => void entered.push(name) });
  const flow = context.flow("story", {
    a: enter("a"),
    b: enter("b"),
    c: enter("c"),
  });
  assert.equal(flow.current, "a");
  assert.deepEqual(entered, []);
  await settle();
  assert.deepEqual(entered, ["a"]);

  assert.equal(flow.go("c"), true);
  assert.equal(flow.go("c"), false);
  assert.equal(flow.next(), false);
  assert.deepEqual(entered, ["a", "c"]);

  flow.go("a");
  assert.equal(flow.next({ from: "b" }), false);
  assert.equal(flow.next({ from: ["a", "b"] }), true);
  assert.equal(flow.current, "b");
  assert.equal(flow.has("c"), true);
  assert.equal(flow.has("toString"), false);
  assert.throws(() => flow.go("nope"), /has no state "nope"/);
});

test("flows defined before the project is mounted wait for it", async () => {
  const { context, events } = setup({ mounted: false });
  const entered = [];
  const states = (name) => ({
    a: { enter: () => void entered.push(`${name}:a`) },
    b: { enter: () => void entered.push(`${name}:b`) },
  });
  context.flow("waiting", states("waiting"));
  context.flow("moved", states("moved")).go("b");
  await settle();
  assert.deepEqual(entered, ["moved:b"]);
  events.emit("project:lifecycle", { state: "mounted" });
  assert.deepEqual(entered, ["moved:b", "waiting:a"]);
  events.emit("project:lifecycle", { state: "mounted" });
  assert.equal(entered.length, 2);
});

test("the context module needs a Host", async () => {
  const { REMIX_CONTEXT_KEY } = await import("@remixapp/sdk");
  await assert.rejects(import("@remixapp/sdk/context?outside"), /Host/);
  const { context } = setup();
  globalThis[REMIX_CONTEXT_KEY] = context;
  const module = await import("@remixapp/sdk/context");
  assert.equal(module.context, context);
  delete globalThis[REMIX_CONTEXT_KEY];
});

test("a move made while defining the project replaces the initial entry", async () => {
  const { context } = setup();
  const entered = [];
  const flow = context.flow(
    "story",
    { a: { enter: () => void entered.push("a") }, b: {}, c: {} },
    { initial: "a" },
  );
  flow.go("b");
  await settle();
  assert.deepEqual(entered, []);
  assert.throws(() => context.flow("x", {}), /has no states/);
  assert.throws(() => context.flow("x y", { a: {} }), /Invalid flow name/);
  assert.throws(() => context.flow("x", { a: {} }, { initial: "b" }));
});

test("leaving a state releases everything it started", async () => {
  const env = setup();
  const { context, events, holds, sessionListeners, commands } = env;
  const seen = [];
  let scope;
  const flow = context.flow("story", {
    a: {
      enter(value) {
        scope = value;
        scope.lifecycle.setTimeout(() => seen.push("timer"), 10);
        scope.events.on("project:lifecycle", () => seen.push("event"));
        scope.session.on("started", () => seen.push("session"));
        scope.manager.commands.register("hint", { handler() {} });
        scope.device.screen.keepAwake();
      },
    },
    b: {},
  });
  await settle();
  assert.equal(scope.session.id, "s1");
  events.emit("project:lifecycle", { state: "mounted" });
  assert.deepEqual(seen, ["event"]);
  assert.equal(sessionListeners.size, 1);
  assert.equal(commands.has("hint"), true);
  assert.equal(holds.at(-1), true);

  flow.go("b");
  events.emit("project:lifecycle", { state: "resumed" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(seen, ["event"]);
  assert.equal(sessionListeners.size, 0);
  assert.equal(commands.has("hint"), false);
  assert.equal(holds.at(-1), false);
  assert.equal(scope.lifecycle.signal.aborted, true);
  await assert.rejects(scope.mqtt.publish("main", "t", "p"), {
    name: "AbortError",
    message: /flow state ended/,
  });
  assert.deepEqual(env.calls, []);
  await context.mqtt.publish("main", "t", "p");
});

test("keep-awake lasts while any flow asks for it", async () => {
  const { context, holds } = setup();
  const awake = { enter: (scope) => void scope.device.screen.keepAwake() };
  const first = context.flow("first", { on: awake, off: {} });
  const second = context.flow("second", { on: awake, off: {} });
  await settle();
  first.go("off");
  await settle();
  assert.equal(holds.at(-1), true);
  second.go("off");
  await settle();
  assert.equal(holds.at(-1), false);
});

test("brightness falls back to the request that is still active", async () => {
  const { context, brightness, subscriptions } = setup();
  const at = (value) => ({
    enter: (scope) => scope.device.screen.setBrightness(value),
  });
  const first = context.flow("first", { off: {}, on: at(0.4) });
  const second = context.flow("second", { off: {}, on: at(0.1) });
  first.go("on");
  second.go("on");
  await settle();
  assert.equal(brightness(), 0.1);
  first.go("off");
  await settle();
  assert.equal(brightness(), 0.1);
  first.go("on");
  await settle();
  assert.equal(brightness(), 0.4);
  first.go("off");
  await settle();
  assert.equal(brightness(), 0.1);
  second.go("off");
  await settle();
  assert.equal(brightness(), 0.8);

  first.go("on");
  await settle();
  await context.device.screen.setBrightness(0.6);
  assert.equal(brightness(), 0.6);
  first.go("off");
  await settle();
  assert.equal(brightness(), 0.6);

  first.go("on");
  await settle();
  await subscriptions.clear();
  assert.equal(brightness(), 0.6);
});

test("leaving a state does not stop a newer vibration", async () => {
  const { context, calls } = setup();
  const buzz = { enter: (scope) => scope.device.vibration.play({}) };
  const first = context.flow("first", { off: {}, on: buzz });
  const second = context.flow("second", { off: {}, on: buzz });
  first.go("on");
  second.go("on");
  first.go("off");
  await settle();
  assert.equal(calls.filter(([name]) => name === "vibrate.stop").length, 0);
  second.go("off");
  await settle();
  assert.equal(calls.filter(([name]) => name === "vibrate.stop").length, 1);
});

test("a state may move on while it is being entered", async () => {
  const { context } = setup();
  const seen = [];
  const other = context.flow("other", { idle: {}, busy: {} });
  const flow = context.flow("story", {
    a: {},
    b: {
      enter() {
        other.go("busy");
        flow.go("c");
      },
    },
    c: { enter: () => void seen.push("c") },
  });
  flow.subscribe((state) => seen.push(`first:${state}`));
  const stop = flow.subscribe((state) => seen.push(`second:${state}`));
  flow.go("b");
  stop();
  flow.go("a");
  assert.deepEqual(seen, [
    "first:a",
    "second:a",
    "first:b",
    "second:b",
    "first:c",
    "second:c",
    "c",
    "first:a",
  ]);
  assert.equal(other.current, "busy");
});

test("a failing state is reported and the flow keeps working", async (t) => {
  const { context } = setup();
  const error = t.mock.method(console, "error", () => undefined);
  const flow = context.flow("story", {
    a: {},
    b: {
      enter() {
        throw new Error("broken");
      },
    },
    c: {
      enter: (scope) =>
        new Promise((_, reject) => {
          scope.lifecycle.signal.addEventListener("abort", () =>
            reject(scope.lifecycle.signal.reason),
          );
        }),
    },
  });
  flow.go("b");
  await settle();
  assert.equal(error.mock.callCount(), 1);
  flow.go("c");
  flow.go("a");
  await settle();
  assert.equal(error.mock.callCount(), 1);
  assert.equal(flow.current, "a");
});

test("operators see and move only the flows meant for them", async () => {
  const { context, commands, updates } = setup();
  assert.equal(updates.length, 0);
  context.flow("hidden", { a: {}, b: {} }, { operator: false });
  assert.equal(updates.length, 0);
  assert.equal(commands.size, 0);

  const flow = context.flow(
    "story",
    { a: { label: "Intro" }, b: {} },
    { label: "Story" },
  );
  assert.deepEqual(updates.at(-1).flows, [
    {
      name: "story",
      label: "Story",
      current: "a",
      states: [
        { id: "a", label: "Intro" },
        { id: "b", label: "b" },
      ],
    },
  ]);
  updates.at(-1).move("story", "b");
  assert.equal(flow.current, "b");
  assert.equal(updates.at(-1).flows[0].current, "b");

  const { handler } = commands.get("remix.flow.go");
  handler({ flow: "story", state: "a" });
  assert.equal(flow.current, "a");
  assert.throws(() => handler({ flow: "hidden", state: "b" }), /Unknown flow/);
  assert.throws(() => handler({ flow: "story", state: "x" }), /no state/);
});

test("a state receives args and enters again when they are given", async () => {
  const { context } = setup();
  const entered = [];
  const flow = context.flow("app", {
    home: {},
    messages: {
      enter(scope, args) {
        entered.push([scope, args]);
      },
    },
  });
  assert.equal(flow.entry.state, "home");
  assert.equal(flow.entry.args, undefined);

  const mom = { threadId: "mom" };
  assert.equal(flow.go("messages", { args: mom, from: "home" }), true);
  const first = flow.expect("messages");
  assert.equal(first, flow.entry);
  assert.equal(first.args, mom);
  assert.deepEqual(entered, [[first.scope, mom]]);

  assert.equal(flow.go("messages"), false);
  assert.equal(
    flow.go("messages", { args: { threadId: "dad" }, from: "home" }),
    false,
  );
  assert.equal(flow.entry, first);

  assert.equal(flow.go("messages", { args: { threadId: "dad" } }), true);
  assert.equal(flow.entry.args.threadId, "dad");
  assert.equal(first.args.threadId, "mom");
  assert.equal(first.scope.lifecycle.signal.aborted, true);
  assert.equal(flow.entry.scope.lifecycle.signal.aborted, false);
  assert.equal(entered.length, 2);

  flow.go("home");
  assert.throws(() => flow.expect("messages"), /is in state "home"/);
  assert.throws(() => flow.expect("nope"), /has no state "nope"/);
  assert.throws(() => flow.go("messages"), /needs args to enter "messages"/);
  assert.equal(flow.current, "home");
  assert.equal(flow.entry.scope.lifecycle.signal.aborted, false);
});

test("the entry is ready before its state is entered", async () => {
  const { context, events, holds } = setup({ mounted: false });
  let entered;
  const flow = context.flow("app", {
    home: { enter: (scope) => void (entered = scope) },
    other: {},
  });
  const { scope } = flow.entry;
  scope.device.screen.keepAwake();
  await settle();
  assert.equal(entered, undefined);
  assert.equal(holds.at(-1), true);
  events.emit("project:lifecycle", { state: "mounted" });
  assert.equal(entered, scope);

  const seen = [];
  flow.subscribe(() => seen.push(flow.entry.scope.lifecycle.signal.aborted));
  flow.go("other");
  await settle();
  assert.deepEqual(seen, [false, false]);
  assert.equal(scope.lifecycle.signal.aborted, true);
  assert.equal(holds.at(-1), false);
});

test("a preset lets operators, next and initial enter a state with args", () => {
  const { context, commands, updates } = setup();
  const entered = [];
  const states = {
    home: {},
    call: {
      preset: { caller: "mom" },
      enter: (_scope, args) => void entered.push(args.caller),
    },
    messages: { enter(_scope, _args) {} },
  };
  const flow = context.flow("app", states);
  assert.deepEqual(updates.at(-1).flows[0].states, [
    { id: "home", label: "home" },
    { id: "call", label: "call" },
    { id: "messages", label: "messages", disabled: true },
  ]);
  const { handler } = commands.get("remix.flow.go");
  handler({ flow: "app", state: "call" });
  flow.go("call", { args: { caller: "dad" } });
  flow.go("home");
  flow.next();
  assert.deepEqual(entered, ["mom", "dad", "mom"]);
  assert.throws(() => flow.next(), /needs args/);
  assert.throws(() => handler({ flow: "app", state: "messages" }), /needs args/);
  assert.equal(flow.current, "call");

  assert.throws(
    () => context.flow("app", states, { initial: "messages" }),
    /needs args/,
  );
  assert.equal(flow.go("home"), true);
  const started = context.flow("second", states, { initial: "call" });
  assert.equal(started.entry.args.caller, "mom");
});

test("defining a flow again replaces the earlier one", async (t) => {
  t.mock.method(console, "warn", () => undefined);
  const { context, updates } = setup();
  let scope;
  const first = context.flow("story", {
    a: {
      enter(value) {
        scope = value;
      },
    },
    b: {},
  });
  await settle();
  const second = context.flow("story", { a: {}, b: {} });
  assert.equal(scope.lifecycle.signal.aborted, true);
  assert.equal(first.go("b"), false);
  assert.equal(second.go("b"), true);
  assert.equal(updates.at(-1).flows.length, 1);
});

test("flows end with the project", async () => {
  const { context, subscriptions, updates } = setup();
  const guarded = guardProjectContext(
    context,
    subscriptions.revoked,
    () => undefined,
  );
  let scope;
  const flow = guarded.flow("story", {
    a: {
      enter(value) {
        scope = value;
      },
    },
    b: {},
  });
  await settle();
  subscriptions.abort();
  assert.equal(scope.lifecycle.signal.aborted, true);
  assert.equal(flow.go("b"), false);
  assert.deepEqual(updates.at(-1).flows, []);
  assert.throws(() => guarded.flow("late", { a: {} }), { name: "AbortError" });
  await subscriptions.clear();
});

test("releasing a component scope ends everything it started", async () => {
  const env = setup();
  const { context, events, holds, sessionListeners, commands } = env;
  const seen = [];
  const { scope, release } = context[REMIX_CREATE_SCOPE]();
  const other = context[REMIX_CREATE_SCOPE]();
  assert.equal("flow" in scope, false);
  scope.lifecycle.setTimeout(() => seen.push("timer"), 10);
  other.scope.lifecycle.setTimeout(() => seen.push("other"), 10);
  scope.events.on("project:lifecycle", () => seen.push("event"));
  scope.session.on("reset", () => undefined);
  scope.manager.commands.register("hint", { handler() {} });
  scope.device.screen.keepAwake();
  await scope.device.screen.setBrightness(0.2);
  await scope.device.vibration.play({});
  assert.equal(env.brightness(), 0.2);
  assert.equal(holds.at(-1), true);

  release();
  release();
  events.emit("project:lifecycle", { state: "resumed" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(seen, ["other"]);
  assert.equal(sessionListeners.size, 0);
  assert.equal(commands.has("hint"), false);
  assert.equal(holds.at(-1), false);
  assert.equal(env.brightness(), 0.8);
  assert.equal(env.calls.at(-1)[0], "vibrate.stop");
  await assert.rejects(scope.mqtt.publish("main", "t", "p"), {
    name: "AbortError",
    message: /component was destroyed/,
  });
  scope.manager.commands.register("late", { handler() {} });
  assert.equal(commands.has("late"), false);
  await other.scope.mqtt.publish("main", "t", "p");
});

test("a new component takes over the commands of the previous one", () => {
  const { context, commands } = setup();
  const command = { handler() {} };
  const first = context[REMIX_CREATE_SCOPE]();
  const second = context[REMIX_CREATE_SCOPE]();
  const unregister = first.scope.manager.commands.register("hint", command);
  second.scope.manager.commands.register("hint", command);
  first.release();
  unregister();
  assert.equal(commands.get("hint"), command);
  second.release();
  assert.equal(commands.has("hint"), false);

  context.manager.commands.register("fixed", command);
  const third = context[REMIX_CREATE_SCOPE]();
  assert.throws(
    () => third.scope.manager.commands.register("fixed", command),
    /duplicate/,
  );
  third.release();
  assert.equal(commands.has("fixed"), true);
});

test("components and flows share the brightness", async () => {
  const { context, brightness } = setup();
  const flow = context.flow("story", {
    off: {},
    on: { enter: (scope) => scope.device.screen.setBrightness(0.4) },
  });
  flow.go("on");
  const { scope, release } = context[REMIX_CREATE_SCOPE]();
  scope.device.screen.setBrightness(0.1);
  await settle();
  assert.equal(brightness(), 0.1);
  release();
  await settle();
  assert.equal(brightness(), 0.4);
  flow.go("off");
  await settle();
  assert.equal(brightness(), 0.8);
});

test("component scopes end with the project", async () => {
  const { context, subscriptions, holds } = setup();
  const { scope } = context[REMIX_CREATE_SCOPE]();
  scope.device.screen.keepAwake();
  subscriptions.abort();
  assert.equal(scope.lifecycle.signal.aborted, true);
  await settle();
  assert.equal(holds.at(-1), false);
  const late = context[REMIX_CREATE_SCOPE]();
  assert.equal(late.scope.lifecycle.signal.aborted, true);
  await assert.rejects(late.scope.mqtt.publish("main", "t", "p"), {
    name: "AbortError",
  });
});

test("the current state is compared in the defined order", () => {
  const { context } = setup();
  const flow = context.flow("story", { c: {}, a: {}, b: {} });
  const compare = (state) =>
    ["<", "<=", ">", ">="].filter((order) => flow.is(order, state));
  assert.deepEqual(compare("c"), ["<=", ">="]);
  assert.deepEqual(compare("a"), ["<", "<="]);
  flow.go("b");
  assert.deepEqual(compare("a"), [">", ">="]);
  assert.deepEqual(compare("b"), ["<=", ">="]);
  flow.go("c");
  assert.deepEqual(compare("b"), ["<", "<="]);
  assert.throws(() => flow.is(">=", "missing"), /no state "missing"/);
  assert.throws(() => flow.is("=", "a"), /Invalid flow comparison: =/);
});

test("integer state names are reported because they lose their order", (t) => {
  const { context } = setup();
  const warn = t.mock.method(console, "warn", () => undefined);
  context.flow("fine", { "4-7": {}, "01": {}, step1: {}, "1.5": {} });
  context.flow("single", { 1: {} });
  assert.equal(warn.mock.callCount(), 0);
  const flow = context.flow("story", { intro: {}, 2: {}, 1: {} });
  assert.deepEqual(flow.states, ["1", "2", "intro"]);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[0], /"story".*\(1, 2\)/);
});
