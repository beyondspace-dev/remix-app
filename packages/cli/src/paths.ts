import path from "node:path";

export function toPosixPath(value: string): string {
  return value.split(path.sep).join(path.posix.sep);
}

export function relativeImport(fromFile: string, targetFile: string): string {
  const fromDir = path.dirname(fromFile);
  let specifier = toPosixPath(path.relative(fromDir, targetFile));

  if (!specifier.startsWith(".")) {
    specifier = `./${specifier}`;
  }

  return specifier;
}

export function packageFileName(name: string, version: string): string {
  return `${sanitizePackagePart(name)}-${sanitizePackagePart(version)}.remixprj`;
}

export function unpackedPackageDirName(name: string, version: string): string {
  return `${sanitizePackagePart(name)}-${sanitizePackagePart(version)}-unpacked`;
}

function sanitizePackagePart(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, "-");
}
