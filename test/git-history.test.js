import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { collectHistoryContext } from "../src/git.js";

function git(root, args) {
  execFileSync("git", ["-C", root, ...args], { stdio: "pipe" });
}

function setupRepository() {
  const root = mkdtempSync(path.join(os.tmpdir(), "verwise-history-test-"));
  git(root, ["init", "-q"]);
  git(root, ["config", "user.email", "test@example.com"]);
  git(root, ["config", "user.name", "Test"]);
  writeFileSync(path.join(root, ".gitignore"), "ignored.txt\n");
  writeFileSync(path.join(root, "tracked.txt"), "base\n");
  git(root, ["add", "."]);
  git(root, ["commit", "-m", "base"]);
  git(root, ["tag", "v1.0.0"]);
  writeFileSync(path.join(root, "tracked.txt"), "committed\n");
  git(root, ["add", "tracked.txt"]);
  git(root, ["commit", "-m", "committed change"]);
  writeFileSync(path.join(root, "tracked.txt"), "local change\n");
  writeFileSync(path.join(root, "untracked.txt"), "untracked change\n");
  writeFileSync(path.join(root, "ignored.txt"), "ignored change\n");
  writeFileSync(path.join(root, "package-lock.json"), "noise\n");
  return root;
}

test("collects a net history diff with local and untracked changes", () => {
  const root = setupRepository();
  try {
    const context = collectHistoryContext(root, true);
    assert.equal(context.sinceTag, "v1.0.0");
    assert.match(context.commits, /committed change/);
    assert.equal((context.diff.match(/diff --git a\/tracked\.txt/g) ?? []).length, 1);
    assert.match(context.diff, /\+local change/);
    assert.match(context.diff, /untracked\.txt/);
    assert.match(context.diff, /diff --git a\/untracked\.txt b\/untracked\.txt/);
    assert.doesNotMatch(context.diff, /ignored\.txt/);
    assert.doesNotMatch(context.diff, /package-lock\.json/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("throws clear errors for missing tags and invalid refs", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "verwise-history-test-"));
  try {
    git(root, ["init", "-q"]);
    assert.throws(
      () => collectHistoryContext(root, true),
      /No git tag found; specify --since-tag <ref> or create a tag first/,
    );

    writeFileSync(path.join(root, "file.txt"), "content\n");
    git(root, ["config", "user.email", "test@example.com"]);
    git(root, ["config", "user.name", "Test"]);
    git(root, ["add", "file.txt"]);
    git(root, ["commit", "-m", "initial"]);
    assert.throws(
      () => collectHistoryContext(root, "missing-ref"),
      /Invalid git ref: missing-ref/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
