import { readFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";

function loadFileConfig() {
  try {
    return JSON.parse(readFileSync(path.join(os.homedir(), ".verwise.json"), "utf8"));
  } catch {
    return {};
  }
}

export function loadConfig(cli = {}) {
  const file = loadFileConfig();
  const env = process.env;
  return {
    provider: cli.provider ?? env.VERWISE_PROVIDER ?? file.provider ?? "deepseek",
    model: cli.model ?? env.VERWISE_MODEL ?? file.model,
    chunkConcurrency: cli.chunkConcurrency ?? env.VERWISE_CHUNK_CONCURRENCY ?? file.chunkConcurrency,
    chunkDelayMs: env.VERWISE_CHUNK_DELAY_MS ?? file.chunkDelayMs,
    deepseekApiKey: env.DEEPSEEK_API_KEY ?? file.deepseekApiKey,
    openaiApiKey: env.OPENAI_API_KEY ?? file.openaiApiKey,
    anthropicApiKey: env.ANTHROPIC_API_KEY ?? file.anthropicApiKey,
    geminiApiKey: env.GEMINI_API_KEY ?? file.geminiApiKey,
    ollamaBaseUrl: env.OLLAMA_BASE_URL ?? file.ollamaBaseUrl ?? "http://localhost:11434/v1",
  };
}
