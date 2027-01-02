# verwise

`verwise` is an AI-powered CLI that reads local git diffs and recommends a semantic version bump (`vMAJOR.MINOR.PATCH+BUILD`) together with a single-line Conventional Commit message.

## Features

- Multi-provider AI support: DeepSeek (default), OpenAI, Anthropic, Gemini, and Ollama.
- Local diff analysis: staged + unstaged + untracked changes by default, or staged changes only with `--staged`.
- Safety/noise filtering: skips `.gitignore` files, lockfiles, binary files, build/cache directories, and untracked files over 500KB.
- Large diff support: automatic map-reduce chunking with a parallel map pass and configurable concurrency.
- Deterministic build number: increments existing build metadata or uses the local commit count + 1.
- Multi-file version support: `package.json`, `Cargo.toml`, `pyproject.toml`, `VERSION`, `build.gradle`, and `build.gradle.kts`.
- Minimal git-inspired CLI output; commit messages are single-line and English-only.

## Requirements

- Works on Linux, macOS, and Windows
- Node.js 18+
- A git repository with `git` available in `PATH`
- API credentials for the selected provider, except Ollama

## Install & Global Link

```sh
npm install
npm run link-cli
# or: npm link
```

On Linux/macOS, run `chmod +x bin/verwise.js` if needed. On Windows, this is not required: `npm link` creates the `verwise.cmd` shim automatically. After linking, `verwise` can be invoked from any directory against any target repository path.

## Platform Notes

- **Linux / macOS:** uses `~/.verwise.json`; run `chmod +x bin/verwise.js` if needed; standard Unix paths are supported.
- **Windows:** use PowerShell, CMD, or Windows Terminal. `~/.verwise.json` resolves to `%USERPROFILE%\.verwise.json` (for example, `C:\Users\<Name>\.verwise.json`). Use Windows-style or forward-slash repository paths.
- **Terminal / progress:** interactive status uses ANSI escape codes and works in modern terminals such as Windows Terminal. On legacy consoles or CI/non-TTY environments, set `NO_COLOR=1` or `CI=1` for plain line-by-line status output.

## Configuration

Create `~/.verwise.json` as needed:

```json
{
  "provider": "deepseek",
  "model": "deepseek-reasoner",
  "deepseekApiKey": "...",
  "openaiApiKey": "...",
  "anthropicApiKey": "...",
  "geminiApiKey": "...",
  "chunkConcurrency": 3,
  "chunkDelayMs": 300
}
```

Supported environment variables:

```sh
VERWISE_PROVIDER
VERWISE_MODEL
DEEPSEEK_API_KEY
OPENAI_API_KEY
ANTHROPIC_API_KEY
GEMINI_API_KEY
OLLAMA_BASE_URL
VERWISE_CHUNK_THRESHOLD
VERWISE_CHUNK_SIZE
VERWISE_CHUNK_CONCURRENCY
VERWISE_CHUNK_DELAY_MS
VERWISE_SKIP_UPDATE_CHECK
```

CLI values take precedence over environment variables, followed by `~/.verwise.json`.

Provider default models:

| Provider | Default model |
| --- | --- |
| DeepSeek | `deepseek-reasoner` |
| OpenAI | `gpt-4o-mini` |
| Anthropic | `claude-3-5-sonnet-latest` |
| Gemini | `gemini-3-flash-preview` |
| Ollama | `llama3` |

Defaults: chunk threshold `100000`, chunk size `35000`, chunk concurrency `3`, and chunk delay `300` ms.

## Usage

```sh
verwise <target-repo-path> [options]
```

| Option | Description |
| --- | --- |
| `--staged` | Analyze the staged diff only |
| `--apply` | Write the recommended version to the detected version file |
| `--provider <name>` | Select `deepseek`, `openai`, `anthropic`, `gemini`, or `ollama` |
| `--model <name>` | Override the provider model |
| `--file <path>` | Select a version file relative to the target repository or an absolute path |
| `--concurrency <n>` | Set the maximum parallel chunk analyses |
| `--since-tag [ref]` | Analyze the accumulated diff since a tag/ref (alias: `--from-tag`) |
| `--update` | Run the verwise self-update flow directly |
| `-h, --help` | Show CLI help |

Examples:

```sh
verwise /path/to/repository
verwise /path/to/repository --staged
verwise /path/to/repository --provider openai --model gpt-4o
verwise /path/to/repository --concurrency 5 --apply
verwise /path/to/repository --file package.json --apply
verwise . --since-tag
verwise . --from-tag v3.0.0
verwise C:\path\to\repository
verwise . --apply
verwise --update
```

## How It Works

1. Collect and filter the local git diff.
2. Select a single-pass analysis or, for large diffs, split it into chunks and run a parallel map pass.
3. Reduce chunk summaries through AI and receive `bump`, `confidence`, `reasons`, and `commit_message`.
4. Compute `+BUILD` locally from existing build metadata or the commit count + 1.
5. Print the recommendation; `--apply` writes `MAJOR.MINOR.PATCH+BUILD` to the selected version file.

The CLI displays `vX.Y.Z+B`, while version files store `X.Y.Z+B`.