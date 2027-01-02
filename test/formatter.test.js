import test from "node:test";
import assert from "node:assert/strict";
import { formatRecommendation } from "../src/formatter.js";

test("formatter uses minimal plain layout and does not truncate commit messages", () => {
  const commit = "feat(core): support large diffs via chunking and add progress indicator";
  const output = formatRecommendation({
    recommendation: "v3.4.0+7",
    bump: "minor",
    confidence: 95,
    commitMessage: commit,
    reasons: ["Supports full diff accuracy."],
    appliedFile: "package.json",
    enabled: false,
  });

  assert.equal(output, `verwise v3.4.0+7 (minor, confidence 95%)

Suggested commit:
  ${commit}

Reasons:
- Supports full diff accuracy.

Applied to: package.json`);
  assert.equal(output.includes("\x1b["), false);
});
