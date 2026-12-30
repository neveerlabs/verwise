import { OpenAICompatibleAdapter } from "./openai-compatible.js";
import { AnthropicAdapter } from "./anthropic.js";
import { GeminiAdapter } from "./gemini.js";

const DEFAULT_MODELS = {
  deepseek: "deepseek-reasoner",
  openai: "gpt-4o-mini",
  ollama: "llama3",
  anthropic: "claude-3-5-sonnet-latest",
  gemini: "gemini-3-flash-preview",
};

export function createAI(config) {
  const provider = (config.provider ?? "deepseek").toLowerCase();
  const model = config.model ?? DEFAULT_MODELS[provider];
  if (!model) throw new Error(`Unknown provider: ${provider}`);

  if (provider === "anthropic") return new AnthropicAdapter(config.anthropicApiKey, model);
  if (provider === "gemini") return new GeminiAdapter(config.geminiApiKey, model);
  if (["deepseek", "openai", "ollama"].includes(provider)) {
    const baseUrl = provider === "deepseek"
      ? "https://api.deepseek.com"
      : provider === "openai"
        ? "https://api.openai.com/v1"
        : config.ollamaBaseUrl;
    const apiKey = provider === "deepseek"
      ? config.deepseekApiKey
      : provider === "openai"
        ? config.openaiApiKey
        : "ollama";
    return new OpenAICompatibleAdapter(baseUrl, apiKey, model);
  }
  throw new Error(`Unknown provider: ${provider}`);
}
