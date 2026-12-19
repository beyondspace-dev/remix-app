import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { ZipFile } from "yazl";

export async function createZipArchive(
  sourceDir: string,
  outputFile: string,
): Promise<void> {
  await fsp.mkdir(path.dirname(outputFile), { recursive: true });
  await fsp.rm(outputFile, { force: true });

  const archive = new ZipFile();
  // Only package regular build outputs. Do not follow symlinks outside the project.
  async function addDirectory(dir: string) {
    for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) await addDirectory(file);
      else if (entry.isFile())
        archive.addFile(
          file,
          path.relative(sourceDir, file).split(path.sep).join("/"),
        );
    }
  }
  const stream = archive.outputStream;
  if (!(stream instanceof Readable)) throw Error("Invalid ZIP output stream");
  archive.on("error", (error) => stream.destroy(error));
  const done = pipeline(archive.outputStream, fs.createWriteStream(outputFile));
  try {
    await Promise.all([
      done,
      addDirectory(sourceDir).then(() => archive.end()),
    ]);
  } catch (error) {
    stream.destroy();
    throw error;
  }
}
