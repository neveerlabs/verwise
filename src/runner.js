import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  collectGitContext,
  collectHistoryContext,
  resolveGitRoot,
  getCommitCount,
} from "./git.js";
import { bumpVersion, readVersion, writeVersion } from "./version.js";
import { loadConfig } from "./config.js";
import { createAI } from "./ai/index.js";
import { formatRecommendation, formatReleaseRecommendation } from "./formatter.js";
import { analyzeDiff } from "./analyzer.js";
import { createProgress } from "./progress.js";

function sanitizeCommitMessage(value) {
  if (typeof value !== "string") return "";
  const firstLine = value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean) ?? "";
  return firstLine
    .replace(/^(?:[-*]\s+|\d+[.)]\s+)/, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseAIResult(raw) {
  if (!raw) throw new Error("AI returned an empty response");
  const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  try {
    const result = JSON.parse(cleaned);
    if (!["major", "minor", "patch"].includes(result.bump)) throw new Error("invalid bump");
    if (!Number.isInteger(result.confidence) || result.confidence < 0 || result.confidence > 100) {
      throw new Error("invalid confidence");
    }
    if (!Array.isArray(result.reasons) || !result.reasons.every((reason) => typeof reason === "string")) {
      throw new Error("invalid reasons");
    }
    const commitMessage = sanitizeCommitMessage(result.commit_message);
    if (!commitMessage) {
      throw new Error("invalid commit_message");
    }
    result.commit_message = commitMessage;
    return result;
  } catch {
    throw new Error("AI response was not valid strict JSON");
  }
}

export function parseReleaseResult(raw) {
  if (!raw) throw new Error("AI returned an empty release response");
  const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  try {
    const result = JSON.parse(cleaned);
    if (!["major", "minor", "patch"].includes(result.bump)) throw new Error("invalid bump");
    if (!Number.isInteger(result.confidence) || result.confidence < 0 || result.confidence > 100) {
      throw new Error("invalid confidence");
    }
    if (!Array.isArray(result.reasons) || !result.reasons.every((reason) => typeof reason === "string")) {
      throw new Error("invalid reasons");
    }
    const title = typeof result.title === "string"
      ? result.title.split(/\r?\n/)[0].replace(/\s+/g, " ").trim()
      : "";
    if (!title) throw new Error("invalid title");
    result.title = title;
    return result;
  } catch {
    throw new Error("AI response was not valid strict release JSON");
  }
}

function repoMetadata(root) {
  try {
    const name = execFileSync("git", ["-C", root, "config", "--get", "remote.origin.url"], { encoding: "utf8" }).trim();
    return { repository: path.basename(root), remote: name || "(none)", branch: currentBranch(root) };
  } catch {
    return { repository: path.basename(root), remote: "(none)", branch: currentBranch(root) };
  }
}

function currentBranch(root) {
  try {
    return execFileSync("git", ["-C", root, "branch", "--show-current"], { encoding: "utf8" }).trim() || "(detached)";
  } catch {
    return "(unknown)";
  }
}

export async function run(options) {
  const progress = createProgress();
  const target = options.target ?? process.cwd();
  const root = resolveGitRoot(target);
  progress.start(options.sinceTag
    ? (options.sinceTag === true ? "Collecting history diff..." : `Collecting history since ${options.sinceTag}...`)
    : "Collecting diff...");
  try {
    const context = options.sinceTag
      ? collectHistoryContext(root, options.sinceTag)
      : collectGitContext(root, options.staged);

    if (!context.diff.trim()) {
      progress.done();
      console.log("No changes to analyze.");
      return;
    }

    progress.update("Loading version configuration...");
    const versionInfo = readVersion(root, options.file);
    const config = loadConfig(options);
    const ai = createAI(config);
    const threshold = Number.parseInt(process.env.VERWISE_CHUNK_THRESHOLD ?? "", 10) || 100_000;
    const chunkSize = Number.parseInt(process.env.VERWISE_CHUNK_SIZE ?? "", 10) || 35_000;
    const configuredConcurrency = options.chunkConcurrency ?? config.chunkConcurrency;
    const parsedConcurrency = Number(configuredConcurrency);
    const concurrency = Number.isInteger(parsedConcurrency) && parsedConcurrency > 0
      ? parsedConcurrency
      : 3;
    const configuredChunkDelay = config.chunkDelayMs;
    const parsedChunkDelay = Number(configuredChunkDelay);
    const chunkDelayMs = Number.isInteger(parsedChunkDelay) && parsedChunkDelay >= 0
      ? parsedChunkDelay
      : 300;
    const analysis = await analyzeDiff({
      ai,
      metadata: repoMetadata(root),
      context,
      parseFinal: options.sinceTag ? parseReleaseResult : parseAIResult,
      threshold,
      chunkSize,
      concurrency,
      chunkDelayMs,
      progress,
      history: options.sinceTag
        ? { sinceTag: context.sinceTag, commits: context.commits }
        : undefined,
    });
    const result = analysis.result;
    progress.update("Computing version...");
    const bumped = bumpVersion(versionInfo.parsed, result.bump);
    const build = versionInfo.parsed.build
      ? Number.parseInt(versionInfo.parsed.build, 10) + 1
      : getCommitCount(root) + 1;
    if (!Number.isFinite(build)) throw new Error("Existing build number is not numeric");

    const recommendation = `v${bumped}+${build}`;
    if (options.apply) {
      writeVersion(versionInfo, `${bumped}+${build}`);
    }

    progress.stop();
    if (analysis.multiPass) console.log(`Analyzed in ${analysis.chunkCount} chunks.`);
    const appliedFile = options.apply ? path.relative(root, versionInfo.file) : null;
    console.log(options.sinceTag
      ? formatReleaseRecommendation({
        recommendation,
        bump: result.bump,
        confidence: result.confidence,
        title: result.title,
        reasons: result.reasons,
        appliedFile,
      })
      : formatRecommendation({
        recommendation,
        bump: result.bump,
        confidence: result.confidence,
        commitMessage: result.commit_message,
        reasons: result.reasons,
        appliedFile,
      }));
  } finally {
    progress.done();
  }
}
