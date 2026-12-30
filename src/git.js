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
const MAX_DIFF_CHARS = 40_000;

function git(root, args) {
  return execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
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
  return NOISE_NAMES.has(base) || NOISE_PATTERNS.some((pattern) => pattern.test(normalized));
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

function truncateDiff(diff) {
  if (diff.length <= MAX_DIFF_CHARS) return diff;
  const marker = "\n\n... [diff truncated after 40,000 characters] ...\n";
  return `${diff.slice(0, MAX_DIFF_CHARS - marker.length)}${marker}`;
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

  for (const file of untrackedFiles) {
    const absolute = path.join(root, file);
    try {
      const size = statSync(absolute).size;
      if (size > 500_000) continue;
      const content = readFileSync(absolute, "utf8");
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
  const filtered = combined
    .split(/(?=diff --git )/)
    .filter((section) => {
      const match = section.match(/^diff --git (?:a\/.+) (?:b\/([^\n]+))/);
      return !match || (!isNoiseFile(match[1]) && !ignored.has(match[1]));
    })
    .join("");
  const files = new Set([
    ...diffFiles(diff).filter((file) => !isNoiseFile(file) && !ignored.has(file)),
    ...untrackedFiles,
  ]);
  const context = truncateDiff(filtered);

  return {
    diff: context,
    files: [...files],
    untrackedFiles,
  };
}

export function getCommitCount(root) {
  try {
    return Number.parseInt(git(root, ["rev-list", "--count", "HEAD"]), 10);
  } catch {
    return 0;
  }
}
