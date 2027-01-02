#!/usr/bin/env node

import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { run } from "../src/runner.js";
import { checkForUpdate } from "../src/update-check.js";

const usage = `Usage: verwise <target-repo-path> [options]

Options:
  --staged          Analyze only staged changes
  --apply           Write the recommended version to the detected version file
  --provider <name> AI provider: deepseek, openai, anthropic, gemini, ollama
  --model <name>    Model name
  --concurrency <n> Maximum parallel chunk analyses
  --file <path>     Version file (relative to target repo or absolute)
  --since-tag [ref] Analyze the accumulated diff since a tag/ref (alias: --from-tag)
  --update          Update verwise now
  -h, --help        Show help`;

export function parseArgs(argv) {
  const options = {};
  const positionals = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") options.help = true;
    else if (arg === "--staged") options.staged = true;
    else if (arg === "--apply") options.apply = true;
    else if (arg.startsWith("--provider=")) options.provider = arg.slice("--provider=".length);
    else if (arg.startsWith("--model=")) options.model = arg.slice("--model=".length);
    else if (arg.startsWith("--concurrency=")) options.chunkConcurrency = arg.slice("--concurrency=".length);
    else if (arg.startsWith("--file=")) options.file = arg.slice("--file=".length);
    else if (arg.startsWith("--since-tag=")) options.sinceTag = arg.slice("--since-tag=".length) || true;
    else if (arg.startsWith("--from-tag=")) options.sinceTag = arg.slice("--from-tag=".length) || true;
    else if (arg === "--since-tag" || arg === "--from-tag") {
      const next = argv[i + 1];
      options.sinceTag = next && !next.startsWith("-") ? next : true;
      if (options.sinceTag !== true) i += 1;
    }
    else if (arg === "--update") options.update = true;
    else if (arg === "--provider" || arg === "--model" || arg === "--file") {
      const value = argv[++i];
      if (!value) throw new Error(`Missing value for ${arg}`);
      options[arg.slice(2)] = value;
    } else if (arg === "--concurrency") {
      const value = argv[++i];
      if (!value) throw new Error(`Missing value for ${arg}`);
      options.chunkConcurrency = value;
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      positionals.push(arg);
    }
  }

  if (positionals.length > 1) throw new Error("Only one target repository path may be provided");
  if (options.staged && options.sinceTag) {
    throw new Error("--staged cannot be combined with --since-tag/--from-tag");
  }
  options.target = positionals[0];
  return options;
}

async function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
      console.log(usage);
    } else {
      const updateResult = await checkForUpdate({
        cwd: process.cwd(),
        forceUpdate: options.update,
      });
      if (updateResult.updateSucceeded) process.exit(0);
      await run(options);
    }
  } catch (error) {
    console.error(`verwise: ${error.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1]
  && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
