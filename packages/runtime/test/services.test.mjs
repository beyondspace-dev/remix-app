import assert from "node:assert/strict";
import test from "node:test";
import { EventBus } from "../src/events.ts";
import { SubscriptionScope } from "../src/subscriptions.ts";
import { createProjectServices } from "../src/services.ts";

function setup(t) {
  const store = Object.create({
    getItem(k) {
      return this[k] ?? null;
    },
    setItem(k, v) {
      this[k] = v;
    },
    removeItem(k) {
      delete this[k];
    },
  });

  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: store,
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { hidden: false },
  });
  t.after(() => {
    delete globalThis.localStorage;
    delete globalThis.document;
  });
}

test("100 destroyed events survive throwing listeners and dispose every scope", async (t) => {
  t.mock.method(console, "error", () => {});
  let count = 0;
  for (let i = 0; i < 100; i++) {
    const scope = new SubscriptionScope();
    const events = new EventBus(scope);
    events.on("project:lifecycle", () => {
      throw Error("project error");
    });
    events.on("project:lifecycle", () => count++);
    events.emit("project:lifecycle", { state: "destroyed" });
    await scope.clear();
    assert.ok(scope.lifecycle.signal.aborted);
    events.emit("project:lifecycle", { state: "destroyed" });
  }
  assert.equal(count, 100);
});

test("session boundaries, storage isolation and cleanup", async (t) => {
  setup(t);
  const scope = new SubscriptionScope();
  const {
    services: { session, storage },
  } = createProjectServices("a", scope.lifecycle, (x) => x, () => undefined);
  const seen = [];
  session.on("started", () => seen.push(session.id));
  session.start("round-1");
  storage.session.set("hint", 1);
  storage.device.set("shared", true);
  storage.project.set("scene", "A");
  assert.throws(() => session.start("other"));
  session.end();
  assert.equal(storage.session.has("hint"), false);
  assert.deepEqual(seen, ["round-1"]);
  const second = createProjectServices(
    "b",
    scope.lifecycle,
    (x) => x,
    () => undefined,
  ).services;
  assert.equal(second.storage.project.get("scene"), undefined);
  assert.equal(second.storage.device.get("shared"), true);
  assert.equal(storage.project.get("scene"), "A");
  await scope.clear();
  assert.throws(() => storage.project.set("scene", "after"));
});

test("remote capability contains only metadata, validates arguments and expires", async (t) => {
  setup(t);
  const scope = new SubscriptionScope();
  const sent = [];
  const api = createProjectServices(
    "a",
    scope.lifecycle,
    (x) => x,
    () => undefined,
    (data) => sent.push(data),
  );
  let calls = 0;
  const unregister = api.services.manager.commands.register("scene", {
    label: "Go",
    parameters: { stage: { type: "integer", min: 1, max: 5, required: true } },
    handler({ stage }) {
      calls++;
      return stage;
    },
  });
  api.flush();
  assert.ok(!("handler" in sent[0].capabilities.commands[0]));
  const execute = (args, delay = 1000) =>
    api.execute("scene", args, Date.now() + delay, async () => {});
  for (const args of [{}, { stage: "1" }, { stage: 9 }, { stage: 1, extra: 1 }])
    await assert.rejects(execute(args));
  await assert.rejects(execute({ stage: 1 }, -500));
  assert.equal(await execute({ stage: 2 }), 2);
  unregister();
  await assert.rejects(execute({ stage: 2 }));
  assert.equal(calls, 1);
  await scope.clear();
});

test("session changes invalidate queued commands even when the same ID is reused", async (t) => {
  setup(t);
  const scope = new SubscriptionScope();
  const api = createProjectServices("a", scope.lifecycle, (x) => x, () => undefined);
  const { session, manager } = api.services;
  session.start("round");
  document.hidden = true;
  let calls = 0;
  manager.commands.register("queued", {
    label: "queued",
    execution: "wait-until-active",
    handler: () => calls++,
  });
  const result = api.execute("queued", {}, Date.now() + 1000, async () => {});
  session.end();
  session.start("round");
  document.hidden = false;
  await assert.rejects(result, /interrupted/);
  assert.equal(api.sessionRevision, 3);
  await scope.clear();
  assert.equal(calls, 0);
});
