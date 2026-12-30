# verwise

`verwise` analyzes local git changes and asks an AI provider for a semantic version bump and Conventional Commit message. It never sends `.gitignore`-excluded files, and build metadata is computed locally.

## Requirements

- Node.js 18+
- A git repository
- API credentials for the selected provider (except Ollama)

## Install and link globally

```sh
npm install
npm run link-cli
# or: npm link
```

The CLI entry is `bin/verwise.js`. On systems that need it, ensure the executable bit is set:

```sh
chmod +x bin/verwise.js
```

## Environment

```sh
export VERWISE_PROVIDER=deepseek
export DEEPSEEK_API_KEY=...

# Optional provider overrides
export VERWISE_MODEL=deepseek-reasoner
export OPENAI_API_KEY=...
export ANTHROPIC_API_KEY=...
export GEMINI_API_KEY=...
export OLLAMA_BASE_URL=http://localhost:11434/v1
```

Provider defaults:

- `deepseek`: `deepseek-reasoner`
- `openai`: `gpt-4o-mini`
- `anthropic`: `claude-3-5-sonnet-latest`
- `gemini`: `gemini-3-flash-preview`
- `ollama`: `llama3`

You can also create `~/.verwise.json` with `provider`, `model`, and provider credentials.

## Usage

```sh
verwise /path/to/repository
verwise /path/to/repository --staged
verwise /path/to/repository --provider openai --model gpt-4o
verwise /path/to/repository --apply
verwise /path/to/repository --file package.json --apply
```

Supported version files are `package.json`, `Cargo.toml`, `pyproject.toml`, `VERSION`, `build.gradle`, and `build.gradle.kts`.

The output uses the form `vMAJOR.MINOR.PATCH+BUILD`. The build number comes from the existing version build metadata, or from `git rev-list --count HEAD + 1`.
