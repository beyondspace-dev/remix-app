import { build, Platform, Arch } from "electron-builder";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { resolve, dirname } from "node:path";
import { existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("..", import.meta.url));
const version = require("../../app/package.json").version;
const variant = process.argv[2];
if (!["debug", "release"].includes(variant))
  throw Error("Expected debug or release");
const apkDir = resolve(root, "../app/android/app/build/outputs/apk", variant);
const apk = `app-${variant}.apk`;
const metadata = JSON.parse(
  readFileSync(resolve(apkDir, "output-metadata.json"), "utf8"),
);
if (
  metadata.applicationId !== "com.fainthit.remix" ||
  !metadata.elements.some(
    (item) => item.outputFile === apk && item.versionName === version,
  )
)
  throw Error("Build the matching Android Host before packaging Manager.");
const output = resolve(root, "../../.remix/installers", variant);
const stage = resolve(root, ".remix", "stage");
mkdirSync(stage, { recursive: true });
writeFileSync(
  resolve(stage, "package.json"),
  JSON.stringify({
    name: "remixapp-manager",
    version,
    main: "main.cjs",
    description: "remixApp Desktop Manager",
    author: "remixApp",
  }),
);
const ico = resolve(root, "src/renderer/public/icon.png");
const electronDist = resolve(
  dirname(require.resolve("electron/package.json")),
  "dist",
);
await build({
  projectDir: root,
  targets: Platform.WINDOWS.createTarget("nsis", Arch.x64),
  config: {
    appId: "com.fainthit.remix.manager",
    productName: "remixApp Manager",
    artifactName: `remixapp-manager-${version}${variant === "debug" ? "-debug" : ""}-x64.exe`,
    ...(existsSync(resolve(electronDist, "electron.exe"))
      ? { electronDist }
      : {}),
    electronVersion: require("electron/package.json").version,
    directories: { app: stage, output },
    files: [
      "package.json",
      { from: resolve(root, "dist"), to: ".", filter: ["**/*", "!**/*.map"] },
    ],
    extraResources: [{ from: resolve(apkDir, apk), to: "host.apk" }],
    asar: false,
    npmRebuild: false,
    win: { icon: ico },
    nsis: { oneClick: false, perMachine: false, allowElevation: false },
  },
  publish: "never",
});
