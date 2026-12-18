import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { readJson, root, run } from "./utils.mjs";

const registry = "https://registry.npmjs.org";
const probePackage = "@remixapp/sdk";

try {
  const { version } = readJson(path.join(root, "package.json"));
  const npmPublished = await isPublished(probePackage, version);
  const githubReleased = hasGitHubRelease(`v${version}`);
  const needed = !(npmPublished && githubReleased);

  writeOutputs({
    version,
    "npm-published": npmPublished,
    "github-released": githubReleased,
    needed,
  });

  console.log(
    `remixApp ${version}: npm published=${npmPublished}, GitHub release=${githubReleased}, release needed=${needed}`,
  );
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Release state error: ${message}`);
  process.exitCode = 1;
}

async function isPublished(name, version) {
  const url = `${registry}/${name.replace("/", "%2F")}/${version}`;
  const response = await fetch(url, {
    headers: { accept: "application/json" },
  });
  if (response.status === 200) return true;
  if (response.status === 404) return false;
  throw new Error(`npm registry returned ${response.status} for ${url}`);
}

function hasGitHubRelease(tag) {
  const result = run("gh", ["release", "view", tag, "--json", "tagName"], {
    allowFailure: true,
    capture: true,
  });
  if (result.status === 0) return true;
  if (/release not found/i.test(result.stderr)) return false;
  throw new Error(`Could not read GitHub release ${tag}:\n${result.stderr}`);
}

function writeOutputs(values) {
  const lines = Object.entries(values).map(
    ([key, value]) => `${key}=${value}`,
  );
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join("\n")}\n`);
  }
}
