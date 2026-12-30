import test from "node:test";
import assert from "node:assert/strict";
import { createProgress } from "../src/progress.js";

test("plain progress writes status to the supplied stderr stream only", () => {
  const writes = [];
  const stream = {
    isTTY: false,
    write(value) {
      writes.push(value);
    },
  };
  const progress = createProgress(stream);

  progress.start("Collecting diff...");
  progress.update("Calling AI...");
  progress.stop();

  assert.deepEqual(writes, ["Collecting diff...\n", "Calling AI...\n"]);
});
