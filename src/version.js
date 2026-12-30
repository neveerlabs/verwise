import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const strategies = [
  {
    name: "package.json",
    matches: (file) => path.basename(file) === "package.json",
    read: (content) => JSON.parse(content).version,
    write: (content, version) => {
      const parsed = JSON.parse(content);
      parsed.version = version;
      const indent = content.match(/^[ \t]+"/m)?.[0].length === 4 ? 4 : 2;
      return `${JSON.stringify(parsed, null, indent)}\n`;
    },
  },
  {
    name: "Cargo.toml",
    matches: (file) => path.basename(file) === "Cargo.toml",
    read: (content) => content.match(/^\s*version\s*=\s*["']([^"']+)["']/m)?.[1],
    write: (content, version) => content.replace(
      /^(\s*version\s*=\s*)["'][^"']*["']/m,
      `$1"${version}"`,
    ),
  },
  {
    name: "pyproject.toml",
    matches: (file) => path.basename(file) === "pyproject.toml",
    read: (content) => content.match(/^\s*version\s*=\s*["']([^"']+)["']/m)?.[1],
    write: (content, version) => content.replace(
      /^(\s*version\s*=\s*)["'][^"']*["']/m,
      `$1"${version}"`,
    ),
  },
  {
    name: "VERSION",
    matches: (file) => path.basename(file) === "VERSION",
    read: (content) => content.trim(),
    write: (_content, version) => `${version}\n`,
  },
  {
    name: "build.gradle",
    matches: (file) => /build\.gradle(?:\.kts)?$/.test(file),
    read: (content) => content.match(/^\s*version(?:Name)?\s*(?:=\s*)?["']([^"']+)["']/m)?.[1],
    write: (content, version) => content.replace(
      /^(\s*version(?:Name)?\s*(?:=\s*)?)["'][^"']*["']/m,
      `$1"${version}"`,
    ),
  },
];

export function parseVersion(value) {
  const match = value?.trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:\+(.+))?$/);
  if (!match) throw new Error(`Invalid semantic version: ${value ?? "(missing)"}`);
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    build: match[4] ?? null,
  };
}

export function detectVersionFile(root, requestedFile) {
  if (requestedFile) {
    const resolved = path.isAbsolute(requestedFile)
      ? path.normalize(requestedFile)
      : path.resolve(root, requestedFile);
    const relative = path.relative(root, resolved);
    if (relative.startsWith("..") || path.isAbsolute(relative)) {
      throw new Error("--file must be inside the target repository");
    }
    if (!existsSync(resolved)) throw new Error(`Version file does not exist: ${resolved}`);
    if (!strategies.some((item) => item.matches(resolved))) {
      throw new Error(`Unsupported version file: ${resolved}`);
    }
    return resolved;
  }

  const candidates = [
    "package.json",
    "Cargo.toml",
    "pyproject.toml",
    "VERSION",
    "build.gradle",
    "build.gradle.kts",
  ];
  for (const candidate of candidates) {
    const file = path.join(root, candidate);
    try {
      if (readFileSync(file, "utf8").length >= 0) return file;
    } catch {
      // Try the next strategy.
    }
  }
  throw new Error("No supported version file found");
}

export function readVersion(root, requestedFile) {
  const file = detectVersionFile(root, requestedFile);
  const strategy = strategies.find((item) => item.matches(file));
  if (!strategy) throw new Error(`Unsupported version file: ${file}`);
  const content = readFileSync(file, "utf8");
  const raw = strategy.read(content);
  if (!raw) throw new Error(`Could not read version from ${path.relative(root, file)}`);
  return { file, strategy, rawVersion: raw, parsed: parseVersion(raw) };
}

export function bumpVersion(parsed, bump) {
  const result = { major: parsed.major, minor: parsed.minor, patch: parsed.patch };
  if (bump === "major") {
    result.major += 1;
    result.minor = 0;
    result.patch = 0;
  } else if (bump === "minor") {
    result.minor += 1;
    result.patch = 0;
  } else if (bump === "patch") {
    result.patch += 1;
  } else {
    throw new Error(`Invalid bump: ${bump}`);
  }
  return `${result.major}.${result.minor}.${result.patch}`;
}

export function writeVersion(versionInfo, version) {
  const content = readFileSync(versionInfo.file, "utf8");
  const updated = versionInfo.strategy.write(content, version);
  if (updated === content) throw new Error(`Could not update ${versionInfo.file}`);
  writeFileSync(versionInfo.file, updated);
}
