import test from "node:test";
import assert from "node:assert/strict";
import { formatRecommendation, formatReleaseRecommendation } from "../src/formatter.js";
import { parseReleaseResult } from "../src/runner.js";
import { buildChunkPrompt, buildPrompt, buildReducePrompt } from "../src/prompt.js";

test("formatter uses minimal plain layout and does not truncate commit messages", () => {
  const commit = "feat(core): support large diffs via chunking and add progress indicator";
  const output = formatRecommendation({
    recommendation: "v3.6.0+11",
    bump: "minor",
    confidence: 95,
    commitMessage: commit,
    reasons: ["Supports full diff accuracy."],
    appliedFile: "package.json",
    enabled: false,
  });

  assert.equal(output, `verwise v3.6.0+11 (minor, confidence 95%)

Suggested commit:
  ${commit}

Reasons:
- Supports full diff accuracy.

Applied to: package.json`);
  assert.equal(output.includes("\x1b["), false);
});

test("release formatter uses title and release notes without a suggested commit", () => {
  const output = formatReleaseRecommendation({
    recommendation: "v3.6.0+10",
    bump: "minor",
    confidence: 100,
    title: "History-aware release recommendations",
    reasons: [
      "Added tag-based accumulated diff collection for committed and local changes.",
      "Added unified release parsing and formatting without per-commit output.",
    ],
    appliedFile: "package.json",
    enabled: false,
  });

  assert.equal(output, `verwise v3.6.0+10 (minor, confidence 100%)

title:
  History-aware release recommendations

Release notes:
- Added tag-based accumulated diff collection for committed and local changes.
- Added unified release parsing and formatting without per-commit output.

Applied to: package.json`);
  assert.doesNotMatch(output, /Suggested commit:/);
});

test("release parser requires title and does not require commit_message", () => {
  const parsed = parseReleaseResult(JSON.stringify({
    bump: "minor",
    confidence: 100,
    title: "History-aware releases",
    reasons: ["One unified release."],
  }));

  assert.equal(parsed.title, "History-aware releases");
  assert.throws(
    () => parseReleaseResult(JSON.stringify({
      bump: "minor",
      confidence: 100,
      reasons: ["Missing title."],
    })),
    /AI response was not valid strict release JSON/,
  );
});

test("history prompts use release schema and omit commit message requirements", () => {
  const history = { sinceTag: "v3.5.0", commits: "abc release commit" };
  const singlePass = buildPrompt({
    metadata: { repository: "demo" },
    files: ["src/a.js"],
    diff: "diff",
    history,
  });
  const reduce = buildReducePrompt({
    metadata: { repository: "demo" },
    diffStat: "1 file changed",
    files: ["src/a.js"],
    summaries: [],
    history,
  });
  const chunk = buildChunkPrompt({
    metadata: { repository: "demo" },
    chunkFiles: ["src/a.js"],
    chunkDiff: "diff",
    history,
  });

  assert.match(singlePass.system, /"title":"concise release title"/);
  assert.doesNotMatch(singlePass.system.split("Rules:", 1)[0], /commit_message/);
  assert.match(reduce.system, /"title":"concise release title"/);
  assert.doesNotMatch(reduce.user, /commit message/i);
  assert.match(chunk.user, /ONE unified update/);
  assert.doesNotMatch(chunk.user, /abc release commit/);
  assert.doesNotMatch(chunk.system, /commit_message/);
});
