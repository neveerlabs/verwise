import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  checkForUpdate,
  compareSemver,
  selectUpdateCommand,
} from "../src/update-check.js";

function silentStderr() {
  return { write() {} };
}

function remoteFetch(version) {
  return async () => ({
    ok: true,
    json: async () => [{ name: `v${version}` }],
  });
}

test("compares semantic versions and build metadata", () => {
  assert.ok(compareSemver("3.2.0+5", "3.3.0+6") < 0);
  assert.equal(compareSemver("3.3.0+6", "3.3.0+6"), 0);
  assert.ok(compareSemver("3.3.1", "3.3.0+99") > 0);
  assert.ok(compareSemver("3.3.0+7", "3.3.0+6") > 0);
  assert.ok(compareSemver("3.3.0+6", "3.3.0+7") < 0);
});

test("an existing session marker skips prompt and network", async () => {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), "verwise-update-test-"));
  const markerPath = path.join(tempDir, "marker");
  writeFileSync(markerPath, "");
  let fetchCalls = 0;
  let promptCalls = 0;

  try {
    const result = await checkForUpdate({
      currentVersion: "3.3.0+6",
      markerPath,
      fetchImpl: async () => {
        fetchCalls += 1;
      },
      confirm: async () => {
        promptCalls += 1;
        return true;
      },
      stdin: { isTTY: true },
      stderr: silentStderr(),
      env: {},
    });

    assert.equal(result.updateAvailable, false);
    assert.equal(fetchCalls, 0);
    assert.equal(promptCalls, 0);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("declining an update writes the session marker and does not update", async () => {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), "verwise-update-test-"));
  const markerPath = path.join(tempDir, "marker");
  let updateCalls = 0;

  try {
    const result = await checkForUpdate({
      currentVersion: "3.2.0+5",
      markerPath,
      fetchImpl: remoteFetch("3.3.0+6"),
      confirm: async () => false,
      stdin: { isTTY: true },
      stderr: silentStderr(),
      env: {},
      runner: () => {
        updateCalls += 1;
        return { status: 0 };
      },
    });

    assert.equal(result.updateAvailable, true);
    assert.equal(result.updateSucceeded, false);
    assert.equal(result.declined, true);
    assert.equal(updateCalls, 0);
    assert.equal(existsSync(markerPath), true);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("non-TTY and CI environments skip the interactive prompt", async () => {
  for (const environment of [
    { stdin: { isTTY: false }, env: {} },
    { stdin: { isTTY: true }, env: { CI: "1" } },
  ]) {
    let promptCalls = 0;
    const result = await checkForUpdate({
      currentVersion: "3.2.0+5",
      markerPath: path.join(os.tmpdir(), `missing-${Math.random()}`),
      fetchImpl: remoteFetch("3.3.0+6"),
      confirm: async () => {
        promptCalls += 1;
        return true;
      },
      stdin: environment.stdin,
      stderr: silentStderr(),
      env: environment.env,
    });

    assert.equal(result.updateAvailable, true);
    assert.equal(promptCalls, 0);
  }
});

test("selects git pull for git installs and npm for global installs", () => {
  const gitCommand = selectUpdateCommand({
    installRoot: "/install",
    runner: () => ({ status: 0, stdout: "true\n" }),
  });
  assert.deepEqual(gitCommand, {
    command: "git",
    args: ["-C", "/install", "pull", "--ff-only"],
  });

  const npmCommand = selectUpdateCommand({
    installRoot: "/install",
    runner: () => ({ status: 1 }),
  });
  assert.deepEqual(npmCommand, {
    command: "npm",
    args: ["install", "-g", "verwise@latest"],
  });
});
