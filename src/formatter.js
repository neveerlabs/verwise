const RESET = "\x1b[0m";
const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";
const GRAY = "\x1b[90m";

function sanitizeCommitMessage(value) {
  return String(value ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function colorEnabled() {
  return !("NO_COLOR" in process.env) && Boolean(process.stdout.isTTY);
}

function style(text, code, enabled) {
  return enabled ? `${code}${text}${RESET}` : text;
}

export function formatRecommendation({
  recommendation,
  bump,
  confidence,
  commitMessage,
  reasons,
  appliedFile,
  enabled = colorEnabled(),
}) {
  const commit = sanitizeCommitMessage(commitMessage);
  const reasonLines = reasons.length
    ? reasons.map((reason) => `- ${reason}`).join("\n")
    : "- No reasons provided.";
  const lines = [
    style(`verwise ${recommendation} (${bump}, confidence ${confidence}%)`, BOLD, enabled),
    "",
    "Suggested commit:",
    `  ${style(commit, BOLD, enabled)}`,
    "",
    "Reasons:",
    style(reasonLines, `${DIM}${GRAY}`, enabled),
  ];

  if (appliedFile) {
    lines.push("");
    lines.push(`Applied to: ${appliedFile}`);
  }

  return lines.join("\n");
}

export function formatReleaseRecommendation({
  recommendation,
  bump,
  confidence,
  title,
  reasons,
  appliedFile,
  enabled = colorEnabled(),
}) {
  const releaseTitle = sanitizeCommitMessage(title);
  const reasonLines = reasons.length
    ? reasons.map((reason) => `- ${reason}`).join("\n")
    : "- No reasons provided.";
  const lines = [
    style(`verwise ${recommendation} (${bump}, confidence ${confidence}%)`, BOLD, enabled),
    "",
    "title:",
    `  ${style(releaseTitle, BOLD, enabled)}`,
    "",
    "Release notes:",
    style(reasonLines, `${DIM}${GRAY}`, enabled),
  ];

  if (appliedFile) {
    lines.push("");
    lines.push(`Applied to: ${appliedFile}`);
  }

  return lines.join("\n");
}
