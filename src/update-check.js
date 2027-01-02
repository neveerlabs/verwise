import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import readline from "node:readline/promises";

const GITHUB_TAGS_URL = "https://api.github.com/repos/neveerlabs/verwise/tags";
const REQUEST_TIMEOUT_MS = 2500;
const UPDATE_MODULE_PATH = fileURLToPath(import.meta.url);
const INSTALL_ROOT = path.resolve(path.dirname(UPDATE_MODULE_PATH), "..");

const SEMVER_PATTERN = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\+(.+))?$/;

export function parseSemver(value) {
  const match = typeof value === "string" ? value.trim().match(SEMVER_PATTERN) : null;
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    build: match[4] ?? null,
  };
}

function compareBuild(left, right) {
  if (left === right) return 0;
  if (left === null) return -1;
  if (right === null) return 1;

  const leftNumber = /^\d+$/.test(left) ? Number(left) : null;
  const rightNumber = /^\d+$/.test(right) ? Number(right) : null;
  if (leftNumber !== null && rightNumber !== null) return leftNumber - rightNumber;
  return left.localeCompare(right, "en");
}

export function compareSemver(left, right) {
  const parsedLeft = typeof left === "string" ? parseSemver(left) : left;
  const parsedRight = typeof right === "string" ? parseSemver(right) : right;
  if (!parsedLeft || !parsedRight) throw new Error("Invalid semantic version");

  for (const field of ["major", "minor", "patch"]) {
    if (parsedLeft[field] !== parsedRight[field]) return parsedLeft[field] - parsedRight[field];
  }
  return compareBuild(parsedLeft.build, parsedRight.build);
}

export function readOwnVersion(moduleUrl = import.meta.url) {
  const modulePath = fileURLToPath(moduleUrl);
  const packagePath = path.resolve(path.dirname(modulePath), "..", "package.json");
  const packageJson = JSON.parse(readFileSync(packagePath, "utf8"));
  return packageJson.version;
}

export function getMarkerPath(ppid = process.ppid) {
  return path.join(os.tmpdir(), `verwise-skip-update-${ppid}`);
}

export async function fetchLatestVersion(fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== "function") return null;
  try {
    const response = await fetchImpl(GITHUB_TAGS_URL, {
      headers: {
        accept: "application/vnd.github+json",
        "user-agent": "verwise",
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const tags = await response.json();
    if (!Array.isArray(tags)) return null;

    const versions = tags
      .map((tag) => tag?.name)
      .filter((tag) => parseSemver(tag));
    if (versions.length === 0) return null;
    return versions.reduce((latest, version) => (
      compareSemver(version, latest) > 0 ? version : latest
    ));
  } catch {
    return null;
  }
}

export async function promptForUpdate(stdin = process.stdin, stderr = process.stderr) {
  const rl = readline.createInterface({ input: stdin, output: stderr });
  try {
    const answer = await rl.question("Update verwise now? [y/N] ");
    return ["y", "yes"].includes(answer.trim().toLowerCase());
  } finally {
    rl.close();
  }
}

function isInteractive(stdin, env) {
  return Boolean(stdin.isTTY)
    && !Object.prototype.hasOwnProperty.call(env, "CI")
    && !Object.prototype.hasOwnProperty.call(env, "NO_COLOR");
}

export function selectUpdateCommand({
  installRoot = INSTALL_ROOT,
  runner = spawnSync,
  platform = process.platform,
}) {
  const gitCheck = runner("git", ["-C", installRoot, "rev-parse", "--is-inside-work-tree"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  if (gitCheck?.status === 0 && gitCheck.stdout?.trim() === "true") {
    return { command: "git", args: ["-C", installRoot, "pull", "--ff-only"] };
  }
  return {
    command: platform === "win32" ? "npm.cmd" : "npm",
    args: ["install", "-g", "verwise@latest"],
  };
}

export function runUpdate({
  installRoot = INSTALL_ROOT,
  runner = spawnSync,
  platform = process.platform,
}) {
  try {
    const update = selectUpdateCommand({ installRoot, runner, platform });
    const result = runner(update.command, update.args, {
      stdio: "inherit",
      shell: false,
    });
    return result?.status === 0;
  } catch {
    return false;
  }
}

function printHint(stderr, localVersion, remoteVersion) {
  stderr.write(`hint: a new version of verwise is available (v${localVersion} -> v${remoteVersion})\n`);
  stderr.write("hint: run 'verwise --update' to upgrade, or answer 'n' to skip for this session\n");
}

export async function checkForUpdate({
  currentVersion,
  cwd,
  forceUpdate = false,
  markerPath = getMarkerPath(),
  fetchImpl = globalThis.fetch,
  stdin = process.stdin,
  stderr = process.stderr,
  env = process.env,
  confirm = promptForUpdate,
  runner = spawnSync,
  installRoot = INSTALL_ROOT,
} = {}) {
  void cwd;
  if (env.VERWISE_SKIP_UPDATE_CHECK) return { updateAvailable: false, updateSucceeded: false };

  if (forceUpdate) {
    const updateSucceeded = runUpdate({ installRoot, runner });
    stderr.write(updateSucceeded
      ? "hint: verwise updated successfully\n"
      : "hint: verwise update failed; continuing\n");
    return { updateAvailable: true, updateSucceeded };
  }

  if (existsSync(markerPath)) return { updateAvailable: false, updateSucceeded: false };

  const localVersion = currentVersion ?? readOwnVersion();
  const remoteVersion = await fetchLatestVersion(fetchImpl);
  if (!remoteVersion || compareSemver(remoteVersion, localVersion) <= 0) {
    return { updateAvailable: false, updateSucceeded: false };
  }

  printHint(stderr, localVersion, remoteVersion);
  if (!isInteractive(stdin, env)) {
    return { updateAvailable: true, updateSucceeded: false };
  }

  let confirmed;
  try {
    confirmed = await confirm(stdin, stderr);
  } catch {
    return { updateAvailable: true, updateSucceeded: false };
  }
  if (!confirmed) {
    try {
      writeFileSync(markerPath, "");
    } catch {
      // Continue normally if the session marker cannot be created.
    }
    return { updateAvailable: true, updateSucceeded: false, declined: true };
  }

  const updateSucceeded = runUpdate({ installRoot, runner });
  stderr.write(updateSucceeded
    ? "hint: verwise updated successfully\n"
    : "hint: verwise update failed; continuing\n");
  return { updateAvailable: true, updateSucceeded };
}
