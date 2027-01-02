import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

const NOISE_NAMES = new Set([
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "Cargo.lock",
]);
const NOISE_PATTERNS = [
  /(^|\/)node_modules\//,
  /(^|\/)(dist|build|coverage)(\/|$)/,
  /\.(?:png|jpe?g|gif|webp|ico|svg|woff2?|ttf|eot|zip|tar|gz|7z|exe|dll|so|dylib|pdf)$/i,
  /\.(?:min\.(?:js|css)|map)$/i,
];
const BINARY_EXTENSIONS = new Set([
  ".bin",
  ".dat",
  ".o",
  ".class",
  ".wasm",
  ".sqlite",
  ".db",
]);
function git(root, args) {
  return execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    maxBuffer: 100 * 1024 * 1024,
  }).trimEnd();
}

export function resolveGitRoot(targetPath) {
  const resolved = path.resolve(targetPath);
  try {
    return git(resolved, ["rev-parse", "--show-toplevel"]);
  } catch {
    throw new Error(`Not a git repository: ${resolved}`);
  }
}

export function isNoiseFile(file) {
  const normalized = file.replaceAll("\\", "/");
  const base = path.posix.basename(normalized);
  return NOISE_NAMES.has(base)
    || isBinaryFile(normalized)
    || NOISE_PATTERNS.some((pattern) => pattern.test(normalized));
}

function isBinaryFile(file) {
  return BINARY_EXTENSIONS.has(path.posix.extname(file).toLowerCase());
}

function ignoredFiles(root, files) {
  if (files.length === 0) return new Set();
  const result = spawnSync(
    "git",
    ["-C", root, "check-ignore", "--no-index", "-z", "--stdin"],
    {
      input: `${files.join("\0")}\0`,
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024,
    },
  );
  if (result.status === 0) return new Set(result.stdout.split("\0").filter(Boolean));
  if (result.status === 1) return new Set();
  throw new Error(result.stderr.trim() || "Could not evaluate .gitignore rules");
}

function diffFiles(diff) {
  const files = new Set();
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      const match = line.match(/^diff --git (?:a\/.+) (?:b\/(.+))$/);
      if (match) files.add(match[1]);
    }
  }
  return [...files];
}

function buildSections(diff) {
  return diff
    .split(/(?=diff --git )/)
    .map((section) => section.trim())
    .filter(Boolean)
    .map((patch) => {
      const match = patch.match(/^diff --git (?:a\/.+) (?:b\/([^\n]+))/);
      return match ? { file: match[1], patch } : null;
    })
    .filter(Boolean);
}

export function collectGitContext(root, staged = false) {
  const head = spawnSync("git", ["-C", root, "rev-parse", "--verify", "HEAD"], {
    encoding: "utf8",
  });
  const hasHead = head.status === 0;

  const diff = hasHead
    ? git(root, staged ? ["diff", "--cached", "--"] : ["diff", "HEAD", "--"])
    : `${git(root, ["diff", "--cached", "--"])}\n${git(root, ["diff", "--"])}`;
  const untracked = git(root, ["ls-files", "--others", "--exclude-standard"]).split("\n").filter(Boolean);
  const candidateFiles = [
    ...diffFiles(diff).filter((file) => !isNoiseFile(file)),
    ...untracked.filter((file) => !isNoiseFile(file)),
  ];
  const ignored = ignoredFiles(root, candidateFiles);
  const untrackedFiles = untracked.filter((file) => !isNoiseFile(file) && !ignored.has(file));
  const untrackedPatches = [];
  const skippedUntrackedFiles = untracked
    .filter((file) => isBinaryFile(file) && !ignored.has(file))
    .map((file) => `${file} (binary-looking)`);

  for (const file of untrackedFiles) {
    const absolute = path.join(root, file);
    try {
      const stat = statSync(absolute);
      if (stat.size > 500 * 1024) {
        skippedUntrackedFiles.push(`${file} (>500KB)`);
        continue;
      }
      const content = readFileSync(absolute, "utf8");
      if (content.includes("\0")) {
        skippedUntrackedFiles.push(`${file} (binary-looking)`);
        continue;
      }
      const patch = content
        .split("\n")
        .map((line) => `+${line}`)
        .join("\n");
      const lines = content.split("\n");
      untrackedPatches.push(`diff --git a/${file} b/${file}\n--- /dev/null\n+++ b/${file}\n@@ -0,0 +1,${lines.length} @@\n${patch}`);
    } catch {
      // Skip files that disappear or cannot be read.
    }
  }

  const combined = [diff, ...untrackedPatches].filter(Boolean).join("\n");
  const sections = buildSections(combined).filter(
    (section) => !isNoiseFile(section.file) && !ignored.has(section.file),
  );
  const fullDiff = sections.map((section) => section.patch).join("\n");
  const files = new Set([
    ...diffFiles(diff).filter((file) => !isNoiseFile(file) && !ignored.has(file)),
    ...untrackedFiles,
  ]);

  const diffStat = [
    hasHead
      ? git(root, staged ? ["diff", "--cached", "--stat", "--"] : ["diff", "HEAD", "--stat", "--"])
      : `${git(root, ["diff", "--cached", "--stat", "--"])}\n${git(root, ["diff", "--stat", "--"])}`,
    untrackedFiles.length
      ? `${untrackedFiles.length} untracked file(s):\n${untrackedFiles.map((file) => ` ${file}`).join("\n")}`
      : "",
    skippedUntrackedFiles.length
      ? `${skippedUntrackedFiles.length} untracked file(s) skipped:\n${skippedUntrackedFiles.map((file) => ` ${file}`).join("\n")}`
      : "",
  ].filter(Boolean).join("\n");

  return {
    diff: fullDiff,
    sections,
    files: [...files],
    untrackedFiles,
    diffStat,
  };
}

export function collectHistoryContext(root, sinceTag) {
  let resolvedRef;
  if (sinceTag === true || sinceTag === "") {
    const described = spawnSync(
      "git",
      ["-C", root, "describe", "--tags", "--abbrev=0"],
      { encoding: "utf8" },
    );
    if (described.status !== 0) {
      throw new Error("No git tag found; specify --since-tag <ref> or create a tag first");
    }
    resolvedRef = described.stdout.trim();
  } else {
    resolvedRef = sinceTag;
  }

  if (!resolvedRef) {
    throw new Error("No git tag found; specify --since-tag <ref> or create a tag first");
  }
  const verified = spawnSync(
    "git",
    ["-C", root, "rev-parse", "--verify", `${resolvedRef}^{commit}`],
    { encoding: "utf8" },
  );
  if (verified.status !== 0) {
    throw new Error(`Invalid git ref: ${resolvedRef}`);
  }

  const diff = git(root, ["diff", resolvedRef, "--"]);
  const untracked = git(root, ["ls-files", "--others", "--exclude-standard"]).split("\n").filter(Boolean);
  const candidateFiles = [
    ...diffFiles(diff).filter((file) => !isNoiseFile(file)),
    ...untracked.filter((file) => !isNoiseFile(file)),
  ];
  const ignored = ignoredFiles(root, candidateFiles);
  const untrackedFiles = untracked.filter((file) => !isNoiseFile(file) && !ignored.has(file));
  const untrackedPatches = [];
  const skippedUntrackedFiles = untracked
    .filter((file) => isBinaryFile(file) && !ignored.has(file))
    .map((file) => `${file} (binary-looking)`);

  for (const file of untrackedFiles) {
    const absolute = path.join(root, file);
    try {
      const stat = statSync(absolute);
      if (stat.size > 500 * 1024) {
        skippedUntrackedFiles.push(`${file} (>500KB)`);
        continue;
      }
      const content = readFileSync(absolute, "utf8");
      if (content.includes("\0")) {
        skippedUntrackedFiles.push(`${file} (binary-looking)`);
        continue;
      }
      const patch = content
        .split("\n")
        .map((line) => `+${line}`)
        .join("\n");
      const lines = content.split("\n");
      untrackedPatches.push(`diff --git a/${file} b/${file}\n--- /dev/null\n+++ b/${file}\n@@ -0,0 +1,${lines.length} @@\n${patch}`);
    } catch {
      // Skip files that disappear or cannot be read.
    }
  }

  const combined = [diff, ...untrackedPatches].filter(Boolean).join("\n");
  const sections = buildSections(combined).filter(
    (section) => !isNoiseFile(section.file) && !ignored.has(section.file),
  );
  const fullDiff = sections.map((section) => section.patch).join("\n");
  const files = new Set([
    ...diffFiles(diff).filter((file) => !isNoiseFile(file) && !ignored.has(file)),
    ...untrackedFiles,
  ]);
  const diffStat = [
    git(root, ["diff", resolvedRef, "--stat", "--"]),
    untrackedFiles.length
      ? `${untrackedFiles.length} untracked file(s):\n${untrackedFiles.map((file) => ` ${file}`).join("\n")}`
      : "",
    skippedUntrackedFiles.length
      ? `${skippedUntrackedFiles.length} untracked file(s) skipped:\n${skippedUntrackedFiles.map((file) => ` ${file}`).join("\n")}`
      : "",
  ].filter(Boolean).join("\n");

  let commits = "";
  try {
    commits = git(root, ["log", "--oneline", `${resolvedRef}..HEAD`]);
  } catch {
    commits = "";
  }

  return {
    diff: fullDiff,
    sections,
    files: [...files],
    untrackedFiles,
    diffStat,
    commits,
    sinceTag: resolvedRef,
  };
}

export function getCommitCount(root) {
  try {
    return Number.parseInt(git(root, ["rev-list", "--count", "HEAD"]), 10);
  } catch {
    return 0;
  }
}
