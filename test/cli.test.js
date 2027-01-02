import test from "node:test";
import assert from "node:assert/strict";
import { parseArgs } from "../bin/verwise.js";

test("parses explicit and automatic history tag options", () => {
  assert.equal(parseArgs([".", "--since-tag", "v1.2.3"]).sinceTag, "v1.2.3");
  assert.equal(parseArgs([".", "--from-tag", "v1.2.3"]).sinceTag, "v1.2.3");
  assert.equal(parseArgs([".", "--since-tag=v1.2.3"]).sinceTag, "v1.2.3");
  assert.equal(parseArgs([".", "--since-tag"]).sinceTag, true);
});

test("does not consume following flags as a history tag", () => {
  const options = parseArgs([".", "--since-tag", "--apply"]);
  assert.equal(options.sinceTag, true);
  assert.equal(options.apply, true);
});

test("rejects combining staged and history modes", () => {
  assert.throws(
    () => parseArgs([".", "--staged", "--since-tag", "v1.2.3"]),
    /--staged cannot be combined with --since-tag\/--from-tag/,
  );
});
