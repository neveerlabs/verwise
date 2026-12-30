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

export function buildPrompt({ metadata, files, diff }) {
  const system = FINAL_RULES;
  const user = `Repository metadata:
${JSON.stringify(metadata, null, 2)}

Changed files:
${files.length ? files.map((file) => `- ${file}`).join("\n") : "(none)"}

Git diff:
${diff || "(empty)"}`;

  return { system, user };
}

export function buildChunkPrompt({ metadata, chunkFiles, chunkDiff }) {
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

  const user = `Repository metadata:
${JSON.stringify(metadata, null, 2)}

Files in this chunk:
${chunkFiles.map((file) => `- ${file}`).join("\n")}

Diff chunk:
${chunkDiff}`;

  return { system, user };
}

export function buildReducePrompt({ metadata, diffStat, files, summaries }) {
  const system = FINAL_RULES;
  const user = `Repository metadata:
${JSON.stringify(metadata, null, 2)}

Diff statistics:
${diffStat || "(none)"}

Changed files:
${files.map((file) => `- ${file}`).join("\n")}

Chunk analyses:
${JSON.stringify(summaries, null, 2)}

Produce the final semantic version bump and commit message using every chunk analysis above.`;

  return { system, user };
}
