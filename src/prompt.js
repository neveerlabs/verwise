const FINAL_RULES = `You are a semantic versioning and commit-message assistant.
Analyze only the supplied repository metadata and diff.
Respond with exactly one JSON object and no Markdown, code fences, or commentary.
Use this exact schema:
{"bump":"major|minor|patch","confidence":85,"reasons":["..."],"commit_message":"feat(scope): ..."}
Rules:
- bump must be major, minor, or patch.
- confidence must be an integer from 0 to 100.
- reasons must be concise strings.
- commit_message MUST be a single line.
- commit_message MUST NOT contain newlines (\n), bullet points (-, *), numbered lists, or markdown.
- commit_message MUST follow Conventional Commits format: type(scope): concise summary.
- Keep commit_message concise, ideally 72 characters or fewer.
- Put all detailed explanations only inside reasons, never in commit_message.
- ALL output fields (commit_message and every item in reasons) MUST be written in English ONLY.
- Do not output Chinese, Russian, Indonesian, or any other non-English language in any output field.
- Keep reasons concise and written in English.
- commit_message must be a clear Conventional Commit message matching the changes.
- Never invent changes not visible in the diff.`;

const RELEASE_FINAL_RULES = `You are a semantic versioning and release-summary assistant.
Analyze only the supplied repository metadata and accumulated diff/log range.
Respond with exactly one JSON object and no Markdown, code fences, or commentary.
Use this exact schema:
{"bump":"major|minor|patch","confidence":85,"title":"concise release title","reasons":["detailed change item","..."]}
Rules:
- bump must be major, minor, or patch.
- confidence must be an integer from 0 to 100.
- title must be a single-line English title representing the recommended release/update scope, without a Conventional Commit prefix.
- reasons must contain detailed, specific English release notes derived from the supplied net diff and commit log.
- Name concrete changed modules, features, and fixes visible in the diff; avoid vague generic statements.
- Prefer 5-12 specific items when enough changes exist.
- Treat the entire range since the tag plus local uncommitted changes as ONE unified release.
- Do not include or require commit_message.
- Do not emit one recommendation per commit.
- Never invent changes not visible in the supplied diff/log range.`;

function historyContext(history, includeCommits = true) {
  if (!history) return "";
  const commits = includeCommits
    ? `Commits in range:
${history.commits || "(none)"}
`
    : "";
  return `Mode: history-aware accumulated diff since tag ${history.sinceTag} (includes uncommitted local changes)
${commits}Treat the entire supplied diff/log range as ONE unified update. Do not count or emit one recommendation per commit. Provide detailed reasons summarizing the accumulated changes.

`;
}

export function buildPrompt({ metadata, files, diff, history }) {
  const system = history ? RELEASE_FINAL_RULES : FINAL_RULES;
  const user = `${historyContext(history)}Repository metadata:
${JSON.stringify(metadata, null, 2)}

Changed files:
${files.length ? files.map((file) => `- ${file}`).join("\n") : "(none)"}

Git diff:
${diff || "(empty)"}`;

  return { system, user };
}

export function buildChunkPrompt({ metadata, chunkFiles, chunkDiff, history }) {
  const system = `You are a code-change analysis assistant.
Analyze only the supplied repository metadata and diff chunk.
Respond with exactly one JSON object and no Markdown, code fences, or commentary.
Use this exact schema:
{"files":["..."],"summary":"...","breaking":false,"features":[],"fixes":[],"notes":[]}
Rules:
- files, summary, features, fixes, and notes must contain only facts visible in this chunk.
- breaking must be true only for a clear breaking change.
- summary and every array item MUST be written in English ONLY.
- Keep the summary and array items concise.
- Do not output Chinese, Russian, Indonesian, or any other non-English language.
- Never invent changes not visible in the diff chunk.`;

  const user = `${historyContext(history, false)}Repository metadata:
${JSON.stringify(metadata, null, 2)}

Files in this chunk:
${chunkFiles.map((file) => `- ${file}`).join("\n")}

Diff chunk:
${chunkDiff}`;

  return { system, user };
}

export function buildReducePrompt({ metadata, diffStat, files, summaries, history }) {
  const system = history ? RELEASE_FINAL_RULES : FINAL_RULES;
  const finalInstruction = history
    ? "Produce the final semantic version bump and release title using every chunk analysis above."
    : "Produce the final semantic version bump and commit message using every chunk analysis above.";
  const user = `${historyContext(history)}Repository metadata:
${JSON.stringify(metadata, null, 2)}

Diff statistics:
${diffStat || "(none)"}

Changed files:
${files.map((file) => `- ${file}`).join("\n")}

Chunk analyses:
${JSON.stringify(summaries, null, 2)}

${finalInstruction}`;

  return { system, user };
}
