import assert from "node:assert/strict";
import { test } from "node:test";

import { vibrationPattern } from "@remixapp/sdk";
import {
  vibrationCode,
  vibrationTextError,
} from "../src/dev-runtime/vibration-editor.ts";
import {
  browserVibrationPattern,
  vibrationSteps,
} from "../src/dev-runtime/vibration.ts";

test("text becomes a vibration pattern", () => {
  assert.deepEqual(vibrationPattern("fff0 FFF_0 999", 50), {
    kind: "pattern",
    repeat: false,
    segments: [
      { duration: 150, intensity: 1 },
      { duration: 50, intensity: 0 },
      { duration: 150, intensity: 1 },
      { duration: 100, intensity: 0 },
      { duration: 150, intensity: 0.6 },
    ],
  });
});

test("the second argument sets the timing and the repetition", () => {
  const read = (...args: Parameters<typeof vibrationPattern>) => {
    const { segments, repeat } = vibrationPattern(...args);
    return [segments.map(({ duration }) => duration), repeat];
  };
  assert.deepEqual(read("f_"), [[50, 50], false]);
  assert.deepEqual(read("f_", {}), [[50, 50], false]);
  assert.deepEqual(read("f_", 80), [[80, 80], false]);
  assert.deepEqual(read("f_", true), [[50, 50], true]);
  assert.deepEqual(read("f_", false), [[50, 50], false]);
  assert.deepEqual(read("f_", { repeat: true }), [[50, 50], true]);
  assert.deepEqual(read("f_", { frameMs: 80, repeat: true }), [[80, 80], true]);
  assert.deepEqual(read("ff __ ff", { duration: 600 }), [
    [200, 200, 200],
    false,
  ]);
  assert.deepEqual(read("f_f", { duration: 100, repeat: true }), [
    [33, 34, 33],
    true,
  ]);
  assert.deepEqual(read("f_f", { duration: 3 }), [[1, 1, 1], false]);
});

test("invalid vibration text is rejected", () => {
  assert.throws(() => vibrationPattern("ffg", 50), /Invalid vibration frame "g"/);
  assert.throws(() => vibrationPattern("", 50), /vibrating frame/);
  assert.throws(() => vibrationPattern("0_ 0", 50), /vibrating frame/);
  for (const frameMs of [0, -1, 1.5, NaN]) {
    assert.throws(() => vibrationPattern("f", frameMs), /positive integer/);
    assert.throws(() => vibrationPattern("f", { frameMs }), /positive integer/);
  }
  for (const duration of [0, -1, 2, 10.5, NaN]) {
    assert.throws(() => vibrationPattern("f_f", { duration }), /at least 3/);
  }
  assert.throws(
    // @ts-expect-error Only one of the two lengths is allowed.
    () => vibrationPattern("f", { frameMs: 50, duration: 100 }),
    /either frameMs or duration/,
  );
});

test("browsers get alternating on and off times", () => {
  const convert = (text: string) =>
    browserVibrationPattern(vibrationSteps(vibrationPattern(text, 10)));
  assert.deepEqual(convert("f9_f"), [20, 10, 10]);
  assert.deepEqual(convert("__f_"), [0, 20, 10, 10]);
  assert.deepEqual(
    browserVibrationPattern(vibrationSteps({ kind: "oneShot", duration: 70 })),
    [70],
  );
  assert.deepEqual(
    browserVibrationPattern(
      vibrationSteps({ kind: "preset", preset: "doubleClick" }),
    ),
    [35, 60, 35],
  );
});

test("the editor accepts the same text as the SDK and copies its code", () => {
  for (const text of ["f", "fff_ 00 9A", "g", "", "0_", "f-f", "가"]) {
    const accepted = vibrationTextError(text) === "";
    if (accepted) assert.doesNotThrow(() => vibrationPattern(text, 50), text);
    else assert.throws(() => vibrationPattern(text, 50), Error, text);
  }
  assert.match(vibrationTextError("f😀"), /"😀"/u);
  assert.equal(
    vibrationCode(" ff_ 9 ", 50, false),
    'vibrationPattern("ff_ 9", 50)',
  );
  assert.equal(
    vibrationCode("f_", 30, true),
    'vibrationPattern("f_", { frameMs: 30, repeat: true })',
  );
});
