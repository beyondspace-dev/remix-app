// Exercise npm create with the packed artifacts, outside the pnpm workspace.
// Only @remixapp uses the temporary registry. Never publish a test version.
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { root, readJson } from "./utils.mjs";

const packages = new Map();
for (const name of ["create", "sdk", "cli"]) {
  const { version } = readJson(join(root, "package.json"));
  const packs = join(root, ".remix/release-packs");
  const tarball = `remixapp-${name}-${version}.tgz`;
  const file = join(packs, tarball);
  const manifest = JSON.parse(
    execFileSync("tar", ["-xOf", tarball, "package/package.json"], {
      cwd: packs,
      encoding: "utf8",
    }),
  );
  if (manifest.version !== version || manifest.name !== `@remixapp/${name}`)
    throw Error("Unexpected package manifest");
  packages.set(manifest.name, { manifest, bytes: readFileSync(file) });
}

const cwd = mkdtempSync(join(tmpdir(), "remix standalone "));
const server = createServer((req, res) => {
  const key = decodeURIComponent(req.url.slice(1).split("?")[0]);
  const item = packages.get(key.replace(/\.tgz$/, ""));
  if (!item) return res.writeHead(404).end();
  const { manifest, bytes } = item;
  if (key.endsWith(".tgz")) return res.end(bytes);
  const { name, version } = manifest;
  const dist = {
    tarball: `${url}/${name}.tgz`,
    integrity: "sha512-" + createHash("sha512").update(bytes).digest("base64"),
  };
  res.setHeader("Content-Type", "application/json");
  res.end(
    JSON.stringify({
      name,
      "dist-tags": { latest: version },
      versions: { [version]: { ...manifest, dist } },
    }),
  );
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const url = `http://127.0.0.1:${server.address().port}`;
const config = join(cwd, "test.npmrc");
try {
  writeFileSync(
    config,
    `@remixapp:registry=${url}/\nyes=true\naudit=false\nfund=false\n`,
  );
  for (const template of ["svelte", "vanilla", "phone", "mqtt"]) {
    const project = join(cwd, template);
    await npm(cwd, [
      "create",
      "@remixapp@latest",
      "--",
      "--name",
      template,
      "--version",
      "0.1.0",
      "--template",
      template,
    ]);
    await npm(project, ["run", "typecheck"]);
    await npm(project, ["run", "build"]);
    if (!existsSync(join(project, "dist", `${template}-0.1.0.remixprj`)))
      throw Error("Missing project archive");
  }
} finally {
  server.close();
  rmSync(cwd, { recursive: true, force: true, maxRetries: 5 });
}

async function npm(dir, args) {
  const win = process.platform === "win32";
  // pnpm release:check passes its own npm_config_user_agent to child processes.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/^npm_(config_|execpath$|lifecycle_)/i.test(key),
    ),
  );
  const child = spawn(
    win ? "cmd.exe" : "npm",
    win ? ["/d", "/c", "npm", ...args] : args,
    {
      cwd: dir,
      stdio: "inherit",
      env: {
        ...env,
        npm_config_userconfig: config,
        npm_config_cache: join(cwd, "cache"),
        REMIXAPP_CREATE_SKIP_INSTALL: "0",
      },
    },
  );
  const [status] = await once(child, "exit");
  if (status !== 0) throw Error(`npm ${args.join(" ")} failed (${status})`);
}
