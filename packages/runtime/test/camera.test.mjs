import assert from "node:assert/strict";
import { test } from "node:test";

import { createCameraContext } from "../src/index.ts";

const LENSES = [
  { id: "0", facing: "back", autoFocus: true, label: "Camera 0 (back)" },
  { id: "1", facing: "front", autoFocus: true, label: "Camera 1 (front)" },
  { id: "2", facing: "back", autoFocus: false, label: "Camera 2 (back)" },
];
const INPUTS = [
  ["front", "camera2 1, facing front"],
  ["wide", "camera2 2, facing back"],
  ["main", "camera2 0, facing back"],
].map(([deviceId, label]) => ({ kind: "videoinput", deviceId, label }));

function setup({ lenses = LENSES, unlocked = false, facing = "wide" } = {}) {
  const opened = [];
  const live = new Set();
  let visible = unlocked;
  const mediaDevices = {
    async enumerateDevices() {
      return visible
        ? INPUTS
        : [{ kind: "videoinput", deviceId: "", label: "" }];
    },
    async getUserMedia({ video }) {
      const deviceId = video.deviceId?.exact ?? facing;
      visible = true;
      opened.push(deviceId);
      live.add(deviceId);
      const track = {
        label: INPUTS.find((input) => input.deviceId === deviceId).label,
        stop: () => live.delete(deviceId),
        addEventListener() {},
      };
      return { getTracks: () => [track], getVideoTracks: () => [track] };
    },
  };
  const ownerDocument = {
    hidden: false,
    defaultView: {
      navigator: { mediaDevices },
      MutationObserver: class {
        observe() {}
        disconnect() {}
      },
    },
    addEventListener() {},
    removeEventListener() {},
  };
  const video = { ownerDocument, isConnected: true, async play() {} };
  const camera = createCameraContext(
    new AbortController().signal,
    lenses ? async () => lenses : undefined,
  );
  return { camera, video, opened, live };
}

test("the back camera that can focus replaces the browser's choice", async () => {
  const { camera, video, opened, live } = setup();
  const attached = await camera.attach(video);
  assert.deepEqual(opened, ["wide", "main"]);
  assert.deepEqual([...live], ["main"]);

  attached.stop();
  assert.equal(live.size, 0);
  await camera.attach(video);
  assert.deepEqual(opened, ["wide", "main", "main"]);
});

test("a browser choice that is already right is not reopened", async () => {
  const { camera, video, opened } = setup({ facing: "main" });
  await camera.attach(video);
  assert.deepEqual(opened, ["main"]);
});

test("a camera can be chosen by its number", async () => {
  const { camera, video, opened, live } = setup({ unlocked: true });
  assert.deepEqual(await camera.list(), LENSES);
  await camera.attach(video, { id: "2" });
  assert.deepEqual(opened, ["wide"]);
  await camera.attach(video, { facing: "front" });
  assert.deepEqual([...live], ["front"]);
});

test("an unknown camera rejects and leaves none open", async () => {
  const { camera, video, live } = setup();
  await assert.rejects(camera.attach(video, { id: "9" }), /not found: 9/);
  assert.equal(live.size, 0);
});

test("without lens details the browser chooses the camera", async () => {
  const { camera, video, opened } = setup({ lenses: null });
  await camera.attach(video);
  assert.deepEqual(opened, ["wide"]);
});
