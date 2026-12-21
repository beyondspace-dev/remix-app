import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { createProjectManifest } from "../src/build.js";
import { loadRemixConfig } from "../src/config.js";
import { RemixCliError } from "../src/errors.js";

const directories: string[] = [];

after(async () => {
  await Promise.all(
    directories.map((directory) =>
      fs.rm(directory, { recursive: true, force: true }),
    ),
  );
});

async function project(config: Record<string, unknown> | string) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "remix-config-"));
  directories.push(directory);
  const source =
    typeof config === "string"
      ? config
      : `export default ${JSON.stringify(config)};\n`;
  await fs.writeFile(path.join(directory, "remix.config.js"), source);
  return directory;
}

const base = { name: "locker", version: "1.0.0", entry: "src/index.ts" };

async function rejects(config: Record<string, unknown>, message: RegExp) {
  await assert.rejects(loadRemixConfig(await project(config)), (error) => {
    assert.ok(error instanceof RemixCliError);
    assert.match(error.message, message);
    return true;
  });
}

test("loads a minimal config", async () => {
  const directory = await project(base);
  const { config, configFile } = await loadRemixConfig(directory);

  assert.equal(config.name, "locker");
  assert.equal(config.version, "1.0.0");
  assert.equal(configFile, path.join(directory, "remix.config.js"));
});

test("checks the design width", async () => {
  const { config } = await loadRemixConfig(
    await project({ ...base, screen: { designWidth: 360 } }),
  );
  assert.equal(config.screen?.designWidth, 360);
  for (const designWidth of [0, -360, "360"]) {
    await rejects({ ...base, screen: { designWidth } }, /screen\.designWidth/);
  }
});

test("checks the system bar block", async () => {
  const { config } = await loadRemixConfig(
    await project({ ...base, screen: { blockSystemBars: false } }),
  );
  assert.equal(config.screen?.blockSystemBars, false);
  await rejects(
    { ...base, screen: { blockSystemBars: "false" } },
    /screen\.blockSystemBars/,
  );
});

test("reports a missing config file", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "remix-config-"));
  directories.push(directory);

  await assert.rejects(loadRemixConfig(directory), /Missing remix config/);
});

test("requires a name, semantic version and entry", async () => {
  await rejects({ ...base, name: "" }, /"name" must be a non-empty string/);
  await rejects({ ...base, version: "1.0" }, /semantic version/);
  await rejects({ ...base, entry: "" }, /"entry" must be a non-empty string/);
});

test("rejects absolute entry and style paths", async () => {
  const absolute = path.resolve(os.tmpdir(), "index.ts");

  await rejects({ ...base, entry: absolute }, /"entry" must use a project-relative path/);
  await rejects(
    { ...base, styles: [absolute] },
    /"styles" must use a project-relative path/,
  );
});

test("accepts every supported constant type", async () => {
  const directory = await project({
    ...base,
    constants: {
      greeting: { default: "hello", pattern: "[a-z]+", max: 10 },
      attempts: { type: "number", default: "3", min: 1, max: 5 },
      sound: { type: "boolean", default: "true" },
      level: {
        type: "select",
        default: "easy",
        options: ["easy", { value: "hard", label: "Hard" }],
      },
      code: { required: true, sensitive: true },
    },
  });

  const { config } = await loadRemixConfig(directory);
  assert.deepEqual(Object.keys(config.constants ?? {}), [
    "greeting",
    "attempts",
    "sound",
    "level",
    "code",
  ]);
});

test("rejects invalid constant definitions", async () => {
  const constant = (definition: Record<string, unknown>, id = "value") => ({
    ...base,
    constants: { [id]: definition },
  });

  await rejects(constant({}, "1st"), /constant ids must start with a letter/);
  await rejects(constant({ secret: true }), /unsupported option: secret/);
  await rejects(constant({ default: 3 }), /"constants.value.default" must be a string/);
  await rejects(constant({ type: "date" }), /has invalid type/);
  await rejects(constant({ type: "select" }), /requires choices/);
  await rejects(
    constant({ type: "select", options: ["a", "a"] }),
    /invalid choice/,
  );
  await rejects(constant({ options: ["a"] }), /options require select/);
  await rejects(constant({ type: "number", min: 5, max: 1 }), /inverted range/);
  await rejects(constant({ type: "boolean", pattern: "x" }), /pattern requires string/);
});

test("rejects defaults that break their own constraints", async () => {
  const constant = (definition: Record<string, unknown>) => ({
    ...base,
    constants: { value: definition },
  });

  await rejects(constant({ type: "number", default: "9", max: 5 }), /invalid default/);
  await rejects(constant({ type: "number", default: "0x10" }), /invalid default/);
  await rejects(constant({ type: "boolean", default: "yes" }), /invalid default/);
  await rejects(
    constant({ type: "select", options: ["a"], default: "b" }),
    /invalid default/,
  );
  await rejects(constant({ pattern: "[0-9]+", default: "abc" }), /invalid default/);
  await rejects(constant({ default: "", allowEmpty: false }), /invalid default/);
});

test("checks Constants templates in runtime config", async () => {
  await rejects(
    { ...base, mqtt: { url: "{{Constants.broker}}" } },
    /references unknown constant: broker/,
  );
  await rejects(
    { ...base, constants: { broker: {} }, mqtt: { url: "{{Constants.broker}}" } },
    /references optional constant without a default: broker/,
  );
  await rejects(
    { ...base, mqtt: { url: "{{Constants.}}" } },
    /malformed Constants template/,
  );
});

test("checks waitForResume and defaults it to false", async () => {
  const rule = { on: "mqtt:message", actions: [{ type: "host.panel.status.clear" }] };
  const { config } = await loadRemixConfig(
    await project({
      ...base,
      nativeEvents: { rules: [rule, { ...rule, waitForResume: true }] },
    }),
  );
  const rules = createProjectManifest(config).nativeEvents?.rules;
  assert.deepEqual(
    rules?.map((item) => item.waitForResume),
    [false, true],
  );
  await rejects(
    { ...base, nativeEvents: { rules: [{ ...rule, waitForResume: "yes" }] } },
    /waitForResume" must be a boolean/,
  );
});
