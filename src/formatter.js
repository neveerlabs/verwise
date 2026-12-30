const RESET = "\x1b[0m";
const BOLD = "\x1b[1m";
const CYAN = "\x1b[36m";
const GREEN = "\x1b[32m";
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
    style("Version Recommendation", BOLD, enabled),
    `Version: ${recommendation}`,
    `Bump: ${bump}`,
    `Confidence: ${confidence}%`,
    "",
  ];

  if (enabled) {
    lines.push(style("Suggested Commit Message (copy this line):", `${BOLD}${CYAN}`, enabled));
    lines.push(style("╭────────────────────────────────────────────────────────────╮", CYAN, enabled));
    lines.push(style(`│ ${commit.padEnd(58).slice(0, 58)} │`, `${BOLD}${GREEN}`, enabled));
    lines.push(style("╰────────────────────────────────────────────────────────────╯", CYAN, enabled));
  } else {
    lines.push("=== Suggested Commit Message (copy this line): ===");
    lines.push(`> ${commit}`);
    lines.push("=================================================");
  }

  lines.push("");
  lines.push(style("Explanation / Reasons:", `${BOLD}${GRAY}`, enabled));
  lines.push(style(reasonLines, DIM, enabled));

  if (appliedFile) {
    lines.push("");
    lines.push(style(`Applied to: ${appliedFile}`, `${BOLD}${GREEN}`, enabled));
  }

  return lines.join("\n");
}
