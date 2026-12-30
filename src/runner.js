import path from "node:path";
import { execFileSync } from "node:child_process";
import { collectGitContext, resolveGitRoot, getCommitCount } from "./git.js";
import { bumpVersion, readVersion, writeVersion } from "./version.js";
import { buildPrompt } from "./prompt.js";
import { loadConfig } from "./config.js";
import { createAI } from "./ai/index.js";
import { formatRecommendation } from "./formatter.js";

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
  const target = options.target ?? process.cwd();
  const root = resolveGitRoot(target);
  const context = collectGitContext(root, options.staged);

  if (!context.diff.trim()) {
    console.log("No changes to analyze.");
    return;
  }

  const versionInfo = readVersion(root, options.file);
  const config = loadConfig(options);
  const ai = createAI(config);
  const prompt = buildPrompt({
    metadata: repoMetadata(root),
    files: context.files,
    diff: context.diff,
  });
  const result = parseAIResult(await ai.complete(prompt));
  const bumped = bumpVersion(versionInfo.parsed, result.bump);
  const build = versionInfo.parsed.build
    ? Number.parseInt(versionInfo.parsed.build, 10) + 1
    : getCommitCount(root) + 1;
  if (!Number.isFinite(build)) throw new Error("Existing build number is not numeric");

  const recommendation = `v${bumped}+${build}`;
  if (options.apply) {
    writeVersion(versionInfo, `${bumped}+${build}`);
  }

  console.log(formatRecommendation({
    recommendation,
    bump: result.bump,
    confidence: result.confidence,
    commitMessage: result.commit_message,
    reasons: result.reasons,
    appliedFile: options.apply ? path.relative(root, versionInfo.file) : null,
  }));
}
