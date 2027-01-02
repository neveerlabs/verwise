import test from "node:test";
import assert from "node:assert/strict";
import { analyzeDiff } from "../src/analyzer.js";

test("large diffs are fully processed through chunk map and reduce passes", async () => {
  const changedLine = "x".repeat(120_000);
  const patch = `diff --git a/large.txt b/large.txt
--- a/large.txt
+++ b/large.txt
@@ -1 +1 @@
-old
+${changedLine}`;
  const chunkTexts = [];
  let mapCalls = 0;
  let reduceCalls = 0;
  let failedFirstChunk = false;
  const ai = {
    async complete(prompt) {
      if (prompt.user.includes("Chunk analyses:")) {
        reduceCalls += 1;
        if (reduceCalls === 1) return "{invalid json";
        return JSON.stringify({
          bump: "patch",
          confidence: 99,
          reasons: ["The complete large-file change was analyzed."],
          commit_message: "fix(core): handle large file change",
        });
      }
      mapCalls += 1;
      if (!failedFirstChunk) {
        failedFirstChunk = true;
        throw new Error("temporary chunk failure");
      }
      const chunkText = prompt.user.split("Diff chunk:\n")[1];
      chunkTexts.push(chunkText);
      return JSON.stringify({
        files: ["large.txt"],
        summary: "Updated the large file.",
        breaking: false,
        features: [],
        fixes: ["Updated large.txt."],
        notes: [],
      });
    },
  };

  const analysis = await analyzeDiff({
    ai,
    metadata: { repository: "demo" },
    context: {
      diff: patch,
      sections: [{ file: "large.txt", patch }],
      files: ["large.txt"],
      diffStat: "1 file changed",
      untrackedFiles: [],
    },
    parseFinal: (raw) => JSON.parse(raw),
    threshold: 100_000,
    chunkSize: 35_000,
  });

  assert.equal(analysis.multiPass, true);
  assert.ok(analysis.chunkCount > 1);
  assert.equal(mapCalls, analysis.chunkCount + 1);
  assert.equal(reduceCalls, 2);
  assert.equal(
    chunkTexts.join("").match(/x/g)?.length - (analysis.chunkCount * 4),
    changedLine.length,
  );
  assert.equal(analysis.result.bump, "patch");
  assert.equal(analysis.result.commit_message, "fix(core): handle large file change");
});

test("large diffs use parallel chunk workers without exceeding concurrency", async () => {
  const patch = `diff --git a/large.txt b/large.txt
--- a/large.txt
+++ b/large.txt
@@ -1 +1 @@
-old
+${"x".repeat(70_000)}`;
  let active = 0;
  let maxActive = 0;
  let mapCalls = 0;
  const chunkSummaries = [];
  const progressMessages = [];

  const ai = {
    async complete(prompt) {
      if (prompt.user.includes("Chunk analyses:")) {
        const summaries = JSON.parse(prompt.user.split("Chunk analyses:\n")[1].split("\n\nProduce")[0]);
        chunkSummaries.push(...summaries);
        return JSON.stringify({
          bump: "patch",
          confidence: 100,
          reasons: ["Chunks were analyzed."],
          commit_message: "fix(core): process chunks",
        });
      }

      active += 1;
      maxActive = Math.max(maxActive, active);
      mapCalls += 1;
      const chunkIndex = mapCalls;
      await new Promise((resolve) => setTimeout(resolve, 10));
      active -= 1;

      return JSON.stringify({
        files: ["large.txt"],
        summary: `Chunk ${chunkIndex}`,
        breaking: false,
        features: [],
        fixes: [],
        notes: [],
      });
    },
  };

  const analysis = await analyzeDiff({
    ai,
    metadata: { repository: "demo" },
    context: {
      diff: patch,
      sections: [{ file: "large.txt", patch }],
      files: ["large.txt"],
      diffStat: "1 file changed",
      untrackedFiles: [],
    },
    parseFinal: (raw) => JSON.parse(raw),
    threshold: 1,
    chunkSize: 10_000,
    concurrency: 2,
    progress: {
      update(message) {
        progressMessages.push(message);
      },
    },
  });

  assert.ok(analysis.chunkCount > 2);
  assert.equal(maxActive, 2);
  assert.equal(mapCalls, analysis.chunkCount);
  assert.deepEqual(
    chunkSummaries.map((summary) => summary.summary),
    Array.from({ length: analysis.chunkCount }, (_, index) => `Chunk ${index + 1}`),
  );
  assert.equal(
    progressMessages.filter((message) => message.startsWith("Analyzed chunk")).at(-1),
    `Analyzed chunk ${analysis.chunkCount}/${analysis.chunkCount}...`,
  );
});

test("failed chunk calls are retried before parallel workers continue", async () => {
  const patch = `diff --git a/large.txt b/large.txt
--- a/large.txt
+++ b/large.txt
@@ -1 +1 @@
-old
+${"x".repeat(40_000)}`;
  let attempts = 0;

  const ai = {
    async complete(prompt) {
      if (prompt.user.includes("Chunk analyses:")) {
        return JSON.stringify({
          bump: "patch",
          confidence: 100,
          reasons: ["Retry succeeded."],
          commit_message: "fix(core): retry chunk",
        });
      }
      attempts += 1;
      if (attempts === 1) throw new Error("temporary failure");
      return JSON.stringify({
        files: ["large.txt"],
        summary: "Retried chunk.",
        breaking: false,
        features: [],
        fixes: [],
        notes: [],
      });
    },
  };

  const analysis = await analyzeDiff({
    ai,
    metadata: { repository: "demo" },
    context: {
      diff: patch,
      sections: [{ file: "large.txt", patch }],
      files: ["large.txt"],
      diffStat: "1 file changed",
      untrackedFiles: [],
    },
    parseFinal: (raw) => JSON.parse(raw),
    threshold: 1,
    chunkSize: 10_000,
    concurrency: 2,
  });

  assert.equal(analysis.multiPass, true);
  assert.equal(attempts, analysis.chunkCount + 1);
});

test("rate-limited chunks back off, retry, and preserve order", async () => {
  const files = ["a.txt", "b.txt", "c.txt", "d.txt"];
  const sections = files.map((file) => ({
    file,
    patch: `diff --git a/${file} b/${file}
--- a/${file}
+++ b/${file}
@@ -1 +1 @@
-old
+${"x".repeat(700)}`,
  }));
  let mapAttempts = 0;
  let backoffCalls = 0;
  const reducedFiles = [];

  const ai = {
    async complete(prompt) {
      if (prompt.user.includes("Chunk analyses:")) {
        const summaries = JSON.parse(prompt.user.split("Chunk analyses:\n")[1].split("\n\nProduce")[0]);
        reducedFiles.push(...summaries.map((summary) => summary.files[0]));
        return JSON.stringify({
          bump: "patch",
          confidence: 100,
          reasons: ["Rate-limited chunk retry succeeded."],
          commit_message: "fix(core): retry chunks",
        });
      }

      mapAttempts += 1;
      if (mapAttempts === 1) {
        const error = new Error("rate limit exceeded");
        error.status = 429;
        error.retryAfter = "0";
        throw error;
      }
      const chunkFile = prompt.user.match(/Files in this chunk:\n- (.+)/)?.[1];
      return JSON.stringify({
        files: [chunkFile],
        summary: `Analyzed ${chunkFile}`,
        breaking: false,
        features: [],
        fixes: [],
        notes: [],
      });
    },
  };

  const analysis = await analyzeDiff({
    ai,
    metadata: { repository: "demo" },
    context: {
      diff: sections.map((section) => section.patch).join("\n"),
      sections,
      files,
      diffStat: "4 files changed",
      untrackedFiles: [],
    },
    parseFinal: (raw) => JSON.parse(raw),
    threshold: 1,
    chunkSize: 1000,
    concurrency: 2,
    chunkDelayMs: 0,
    retryBaseMs: 1,
    sleepImpl: async (ms) => {
      if (ms > 0) backoffCalls += 1;
    },
  });

  assert.equal(analysis.chunkCount, 4);
  assert.equal(mapAttempts, 5);
  assert.equal(backoffCalls, 1);
  assert.deepEqual(reducedFiles, files);
});
