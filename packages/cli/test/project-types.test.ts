import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { createServer, mergeConfig } from "vite";

import { buildProject } from "../src/build.js";
import { resourceUrlConfig } from "../src/resources.js";
import { generateTypes } from "../src/types.js";

const modules = fileURLToPath(new URL("../node_modules", import.meta.url));
const directories: string[] = [];

after(async () => {
  for (const directory of directories) {
    await fs.unlink(path.join(directory, "node_modules"));
    await fs.rm(directory, { recursive: true, force: true });
  }
});

async function project(files: Record<string, string | Buffer>) {
  const directory = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "remix-types-")),
  );
  directories.push(directory);
  await fs.symlink(modules, path.join(directory, "node_modules"), "junction");
  files = { "package.json": '{"type":"module"}', ...files };
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(directory, name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content);
  }
  return directory;
}

const config = (fields = "") => `
import { defineConfig } from "@remixapp/sdk/config";
export default defineConfig({
  projectId: "types",
  name: "types",
  version: "1.0.0",
  entry: "src/index.ts",
  ${fields}
});
`;

/** Returns the lines of `src/index.ts` that TypeScript rejects. */
function rejectedLines(cwd: string): string[] {
  const entry = path.join(cwd, "src", "index.ts");
  const program = ts.createProgram(
    [entry, path.join(cwd, ".remix", "types.d.ts")],
    {
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      types: [],
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
    },
  );
  const lines = new Set<string>();
  for (const { file, start, messageText } of ts.getPreEmitDiagnostics(program)) {
    assert.equal(file && path.resolve(file.fileName), entry, String(messageText));
    const { line } = file!.getLineAndCharacterOfPosition(start!);
    lines.add(file!.text.split("\n")[line]);
  }
  return [...lines];
}

const source = `
import { context } from "@remixapp/sdk/context";
const { constants, resources, audio, images } = context;
declare const imported: string;
const host: string = constants.host;
const volume: string = constants.volume;
const note: string | undefined = constants.note;
const noteError: string = constants.note;
const mode: "easy" | "hard" = constants.mode;
const modeError = constants.mode === "normal";
const typo = constants.hots;
resources.url("bg image.png");
audio.preload(["audio/a.wav", "bg image.png"]);
audio.play("audio/b.wav");
resources.url("audio");
audio.play(imported);
audio.stop("/src/a.wav");
images.preload(["bg image.png", imported]);
images.preload(["bg image.png", "bg.png"]);
`;
const resources = { "resources/bg image.png": "x", "resources/audio/a.wav": "x" };
const constants = `constants: {
    host: { required: true },
    volume: { default: "1", type: "number" },
    note: {},
    mode: { default: "easy", type: "select", options: ["easy", { value: "hard" }], allowEmpty: false },
  },`;

test("project code is checked against its constants and resources", async () => {
  const cwd = await project({
    "remix.config.ts": config(constants),
    "src/index.ts": source,
    ...resources,
  });
  await generateTypes(cwd);
  assert.deepEqual(rejectedLines(cwd), [
    "const noteError: string = constants.note;",
    'const modeError = constants.mode === "normal";',
    "const typo = constants.hots;",
    'audio.play("audio/b.wav");',
    'resources.url("audio");',
    'images.preload(["bg image.png", "bg.png"]);',
  ]);
});

test("each part of the type check can be turned off", async () => {
  const cwd = await project({
    "remix.config.ts": config(`types: { resources: false }, ${constants}`),
    "src/index.ts": source,
    ...resources,
  });
  await generateTypes(cwd);
  assert.equal(rejectedLines(cwd).length, 3);
  await fs.writeFile(
    path.join(cwd, "remix.config.ts"),
    config(`types: false, ${constants}`),
  );
  await generateTypes(cwd);
  assert.deepEqual(rejectedLines(cwd), [
    'const mode: "easy" | "hard" = constants.mode;',
  ]);
});

test("built CSS uses the packaged resource itself", async () => {
  const cwd = await project({
    "remix.config.ts": config('styles: ["src/style.css"],'),
    "src/index.ts": 'import "./deep/a.css"; export const mount = () => {};',
    "src/style.css": `
      .alias { background: url("$resources/bg image.png"); }
      .relative { background: url(../resources/icons/한글.svg#mark); }
      .own { background: url("./own.png"); }`,
    "src/own.png": "own",
    "src/deep/a.css": '.deep { background: url("../../resources/a.png"); }',
    "resources/a.png": Buffer.alloc(9000, 1),
    "resources/bg image.png": "x",
    "resources/icons/한글.svg": "<svg/>",
  });
  const output = await buildProject({ cwd, unpack: true });
  const css = await fs.readFile(path.join(output, "src", "style.css"), "utf8");
  const urls = [...css.matchAll(/url\(([^)]*)\)/g)].map(([, url]) =>
    decodeURI(url.replace(/^["']|["']$/g, "")),
  );
  assert.deepEqual(urls.sort(), [
    "../resources/a.png",
    "../resources/bg image.png",
    "../resources/icons/한글.svg#mark",
    "data:image/png;base64,b3du",
  ]);
  assert.deepEqual((await fs.readdir(path.join(output, "src"))).sort(), [
    "index.js",
    "style.css",
  ]);

  for (const missing of ["$resources/none.png", "../resources/A.png"]) {
    await fs.writeFile(
      path.join(cwd, "src", "style.css"),
      `.a { background: url("${missing}"); }`,
    );
    await assert.rejects(
      buildProject({ cwd, unpack: true }),
      /missing resource: resources\/(none|A)\.png \(src\/style\.css\)/,
    );
  }
});

test("the development server reports a missing resource and keeps going", async () => {
  const cwd = await project({
    "src/style.css": `.a { background: url("$resources/a.png"); }
      .c { background: url("$resources/c.svg"); }
      .b { background: url("../resources/none.png"); }`,
    "resources/a.png": "x",
    "resources/c.svg": "<svg/>",
  });
  const errors: string[] = [];
  const ignore = () => undefined;
  const server = await createServer(
    mergeConfig(
      {
        configFile: false,
        root: cwd,
        appType: "custom",
        server: { middlewareMode: true, ws: false },
        optimizeDeps: { noDiscovery: true },
        customLogger: {
          info: ignore,
          warn: ignore,
          warnOnce: ignore,
          clearScreen: ignore,
          hasErrorLogged: () => false,
          hasWarned: false,
          error: (message: string) => errors.push(message),
        },
      },
      resourceUrlConfig(cwd, "serve", {}),
    ),
  );
  try {
    const result = await server.transformRequest("/src/style.css");
    const urls = [...result!.code.matchAll(/url\(\\?"([^"\\]*)/g)];
    assert.deepEqual(
      urls.map(([, url]) => url),
      ["/resources/a.png", "/resources/c.svg", "/resources/none.png"],
    );
    assert.equal(errors.length, 1);
    assert.match(errors[0], /missing resource: resources\/none\.png/);
  } finally {
    await server.close();
  }
});
