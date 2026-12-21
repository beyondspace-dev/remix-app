import assert from "node:assert/strict";
import { test } from "node:test";

class Node {
  connect() {}
  disconnect() {}
}
class BufferSource extends Node {
  start(_when, offset) {
    this.offset = offset;
    nodes.push(this);
  }
  stop() {
    this.stopped = true;
  }
}
class Param {
  value = 1;
  cancelScheduledValues() {}
  setValueAtTime(value) {
    this.value = value;
  }
  linearRampToValueAtTime(value) {
    this.value = value;
  }
}
class FakeContext {
  state = "running";
  currentTime = 0;
  destination = {};
  constructor() {
    engine = this;
  }
  createGain() {
    const gain = Object.assign(new Node(), { gain: new Param() });
    gains.push(gain);
    return gain;
  }
  createMediaElementSource() {
    return new Node();
  }
  createBufferSource() {
    return new BufferSource();
  }
  async decodeAudioData() {
    decoded += 1;
    return { duration: 2, length: samples, numberOfChannels: 1 };
  }
  async resume() {}
  async suspend() {}
}
class FakeAudio {
  constructor(src) {
    this.src = src;
    elements.push(this);
  }
  async play() {
    if (!this.src.includes("missing")) return;
    this.error = {};
    throw new Error("not supported");
  }
  pause() {
    this.paused = true;
  }
  removeAttribute() {}
  load() {}
}

let engine;
let decoded = 0;
let samples = 96000;
let gate = Promise.resolve();
const nodes = [];
const elements = [];
const gains = [];
Object.assign(globalThis, {
  AudioBufferSourceNode: BufferSource,
  AudioContext: FakeContext,
  Audio: FakeAudio,
  fetch: async (url) => {
    await gate;
    return { ok: !url.includes("missing"), arrayBuffer: async () => new ArrayBuffer(0) };
  },
});

const { clearAudioCache, createAudio, releaseMountAudio } = await import(
  "../src/audio.ts"
);
const { createSourceUrl } = await import("../src/source.ts");
const { createScreenHold } = await import("../src/screen-hold.ts");

function setup() {
  clearAudioCache();
  decoded = 0;
  nodes.length = 0;
  elements.length = 0;
  gains.length = 0;
  const controller = new AbortController();
  return { controller, audio: createAudio(controller.signal, (path) => path) };
}

async function isPending(promise) {
  const pending = {};
  const next = new Promise((resolve) => setTimeout(resolve, 5, pending));
  return (await Promise.race([promise, next])) === pending;
}

test("ended tells a finished sound from a stopped one", async () => {
  const { audio } = setup();
  await audio.preload("a.wav");
  const first = await audio.play("a.wav", { volume: 1.4 });
  assert.equal(gains[0].gain.value, 1.4);
  assert.ok(await isPending(first.ended));
  nodes[0].onended();
  assert.equal(await first.ended, "finished");

  const second = await audio.play("a.wav");
  audio.stop("a.wav");
  assert.equal(await second.ended, "stopped");
});

test("the same path restarts unless overlap is requested", async () => {
  const { audio } = setup();
  const first = await audio.play("a.wav");
  const second = await audio.play("a.wav", { overlap: true });
  assert.ok(await isPending(first.ended));
  await audio.play("a.wav");
  assert.equal(await first.ended, "stopped");
  assert.equal(await second.ended, "stopped");
  audio.stopAll();
});

test("only preloaded files are decoded and kept", async () => {
  const { audio } = setup();
  (await audio.play("a.wav")).stop();
  (await audio.play("a.wav")).stop();
  assert.equal(decoded, 0);
  assert.equal(elements.length, 2);

  await audio.preload("a.wav");
  (await audio.play("a.wav")).stop();
  assert.equal(decoded, 1);
  assert.equal(elements.length, 2);
  assert.equal(nodes.length, 1);

  audio.unload("a.wav");
  (await audio.play("a.wav")).stop();
  assert.equal(elements.length, 3);
});

test("the unload option decides what the next mount reuses", async () => {
  const { audio, controller } = setup();
  const files = ["once.wav", "round.wav", "kept.wav", "changed.wav"];
  await audio.preload(["once.wav"]);
  await audio.preload("round.wav", { unload: "onReset" });
  await audio.preload(["kept.wav", "changed.wav"], { unload: "never" });
  await audio.preload("changed.wav", { unload: "onReset" });
  assert.equal(decoded, 4);
  controller.abort();
  releaseMountAudio();

  const next = createAudio(new AbortController().signal, (path) => path);
  for (const path of files) (await next.play(path)).stop();
  assert.equal(nodes.length, 1);
  assert.equal(elements.length, 3);
  next.unload();
  (await next.play("kept.wav")).stop();
  assert.equal(elements.length, 4);
});

test("sounds with a shorter life share the preloaded files", async () => {
  const { audio } = setup();
  const controller = new AbortController();
  const scoped = createAudio(controller.signal, (path) => path);
  await audio.preload(["shared.wav", "waiting.wav"]);
  const background = await audio.play("shared.wav");
  await scoped.play("shared.wav");
  assert.equal(nodes.length, 2);
  controller.abort();
  assert.ok(nodes[1].stopped);
  assert.ok(!nodes[0].stopped);
  (await audio.play("shared.wav", { overlap: true })).stop();
  assert.equal(nodes.length, 3);
  background.stop();
  (await audio.play("shared.wav")).stop();
  (await audio.play("waiting.wav")).stop();
  assert.equal(nodes.length, 4);
  assert.equal(elements.length, 1);
});

test("files are released after playback by default", async () => {
  const { audio } = setup();
  await audio.preload("a.wav");
  const first = await audio.play("a.wav");
  const second = await audio.play("a.wav", { overlap: true });
  first.stop();
  await audio.play("a.wav");
  assert.equal(await second.ended, "stopped");
  assert.equal(nodes.length, 3);
  nodes[2].onended();

  const streamed = await audio.play("a.wav");
  assert.equal(elements.length, 1);
  await audio.preload("a.wav");
  streamed.stop();
  const again = await audio.play("a.wav");
  assert.equal(nodes.length, 4);

  await audio.preload("a.wav");
  again.stop();
  (await audio.play("a.wav")).stop();
  assert.equal(nodes.length, 5);
  assert.equal(decoded, 2);
});

test("other unload options survive playback", async () => {
  const { audio } = setup();
  for (const unload of ["onReset", "never"]) {
    await audio.preload("a.wav", { unload });
    (await audio.play("a.wav")).stop();
    (await audio.play("a.wav")).stop();
  }
  assert.equal(nodes.length, 4);
  assert.equal(decoded, 1);
});

test("playing does not wait for a running preload", async () => {
  const { audio } = setup();
  let open;
  gate = new Promise((resolve) => (open = resolve));
  const loading = audio.preload("a.wav");
  const again = audio.preload("a.wav");
  (await audio.play("a.wav")).stop();
  assert.equal(elements.length, 1);
  open();
  await Promise.all([loading, again]);
  assert.equal(decoded, 1);
});

test("a failed file does not discard the others or block a retry", async () => {
  const { audio } = setup();
  await assert.rejects(audio.preload(["a.wav", "missing.wav"]), /missing\.wav/);
  await assert.rejects(audio.preload("missing.wav"), /Could not load audio/);
  (await audio.play("a.wav")).stop();
  assert.equal(nodes.length, 1);
});

test("large preloads warn instead of dropping files", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const { audio } = setup();
  samples = 14_000_000;
  await audio.preload("a.wav");
  assert.equal(warn.mock.callCount(), 0);
  await audio.preload("b.wav");
  samples = 96000;
  assert.match(warn.mock.calls[0].arguments[0], /107 MB/);
  (await audio.play("a.wav")).stop();
  assert.equal(nodes.length, 1);
});

test("a sound stopped before it starts never plays", async () => {
  const { audio } = setup();
  await audio.preload("a.wav");
  const playing = audio.play("a.wav");
  audio.stop("a.wav");
  assert.equal(await (await playing).ended, "stopped");
  assert.equal(nodes.length, 0);
});

test("pause keeps the position and looping wraps it", async () => {
  const { audio } = setup();
  await audio.preload("a.wav");
  engine.currentTime = 10;
  const sound = await audio.play("a.wav", { loop: true });
  engine.currentTime = 15;
  sound.pause();
  assert.ok(nodes[0].stopped);
  engine.currentTime = 100;
  await sound.resume();
  assert.equal(nodes[1].offset, 1);
  sound.stop();
});

test("stopping the project silences sounds without running follow-up steps", async () => {
  const { audio, controller } = setup();
  const unhandled = [];
  const onUnhandled = (error) => unhandled.push(error);
  process.on("unhandledRejection", onUnhandled);

  await audio.preload("a.wav");
  const sound = await audio.play("a.wav");
  void audio.play("b.wav");
  void audio.preload("c.wav");
  controller.abort();
  assert.ok(nodes[0].stopped);
  assert.ok(await isPending(sound.ended));
  await assert.rejects(audio.play("a.wav"), { name: "AbortError" });
  await new Promise((resolve) => setTimeout(resolve, 10));
  process.off("unhandledRejection", onUnhandled);
  assert.equal(nodes.length, 1);
  assert.deepEqual(unhandled, []);
});

test("missing files and unsafe values are rejected", async () => {
  const { audio } = setup();
  await assert.rejects(audio.play("missing.wav"), /Could not load audio/);
  await assert.rejects(audio.play("a.wav", { volume: 100 }), RangeError);
  await assert.rejects(audio.play("a.wav", { volume: NaN }), RangeError);
  await assert.rejects(audio.play("a.wav", { fadeIn: -1 }), RangeError);
});

test("the screen hold lasts until every request is released", () => {
  const calls = [];
  const controller = new AbortController();
  const keepAwake = createScreenHold(controller.signal, async (enabled) => {
    calls.push(enabled);
  });
  const call = keepAwake();
  const video = keepAwake();
  call();
  call();
  assert.deepEqual(calls, [true]);
  video();
  assert.deepEqual(calls, [true, false]);

  const left = keepAwake();
  controller.abort();
  left();
  keepAwake();
  assert.deepEqual(calls, [true, false, true, false]);
});

test("a browser that blocks autoplay rejects instead of hanging", async () => {
  const { audio } = setup();
  await audio.preload("a.wav");
  engine.state = "suspended";
  const { resume } = engine;
  engine.resume = () => new Promise(() => {});
  await assert.rejects(audio.play("a.wav"), { name: "NotAllowedError" });
  assert.equal(nodes.length, 0);

  engine.resume = resume;
  (await audio.play("a.wav")).stop();
  assert.equal(nodes.length, 1);
  engine.state = "running";
});

test("audio takes a resource path or the URL of an imported file", async () => {
  setup();
  const url = createSourceUrl((path) => new URL(path, "http://host/resources/").href);
  const audio = createAudio(new AbortController().signal, url);
  await audio.play("a.wav");
  const imported = await audio.play("/src/b.wav?no-inline");
  const inlined = await audio.play("data:audio/wav;base64,AA==");
  assert.deepEqual(
    elements.map(({ src }) => src),
    [
      "http://host/resources/a.wav",
      "http://host/src/b.wav?no-inline",
      "data:audio/wav;base64,AA==",
    ],
  );
  audio.stop("http://host/src/b.wav?no-inline");
  assert.equal(await imported.ended, "stopped");
  assert.equal(await isPending(inlined.ended), true);
});
