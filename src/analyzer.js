import { buildPrompt, buildChunkPrompt, buildReducePrompt } from "./prompt.js";

const DEFAULT_THRESHOLD = 100_000;
const DEFAULT_CHUNK_SIZE = 35_000;
const DEFAULT_CONCURRENT_CHUNKS = 3;

async function mapWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function runWorker() {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await worker(items[index], index);
    }
  }

  await Promise.all(Array.from(
    { length: Math.min(concurrency, items.length) },
    () => runWorker(),
  ));
  return results;
}

function splitPatchByLines(patch, limit) {
  if (patch.length <= limit) return [patch];

  const lines = patch.split("\n");
  const headerLines = [];
  let hunkHeader = null;
  let index = 0;
  while (index < lines.length && !lines[index].startsWith("@@")) {
    headerLines.push(lines[index]);
    index += 1;
  }
  const pieces = [];
  let current = "";
  const prefix = () => [...headerLines, ...(hunkHeader ? [hunkHeader] : [])].join("\n");

  const flush = () => {
    if (current.trim()) pieces.push(current.trimEnd());
    current = "";
  };

  for (; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.startsWith("@@")) {
      flush();
      hunkHeader = line;
      current = prefix();
      continue;
    }
    if (line.length > limit) {
      flush();
      for (let offset = 0; offset < line.length; offset += limit) {
        pieces.push(`${prefix()}\n${line.slice(offset, offset + limit)}`);
      }
      continue;
    }
    const candidate = current ? `${current}\n${line}` : `${prefix()}\n${line}`;
    if (candidate.length > limit) {
      flush();
      current = `${prefix()}\n${line}`;
    } else {
      current = candidate;
    }
  }
  flush();
  return pieces;
}

export function buildChunks(sections, limit = DEFAULT_CHUNK_SIZE) {
  const pieces = sections.flatMap((section) => splitPatchByLines(section.patch, limit)
    .map((patch) => ({ file: section.file, patch })));
  const chunks = [];
  let current = { files: [], patches: [], size: 0 };

  const flush = () => {
    if (current.patches.length) {
      chunks.push({ files: [...new Set(current.files)], diff: current.patches.join("\n") });
    }
    current = { files: [], patches: [], size: 0 };
  };

  for (const piece of pieces) {
    if (current.patches.length && current.size + piece.patch.length + 1 > limit) flush();
    current.files.push(piece.file);
    current.patches.push(piece.patch);
    current.size += piece.patch.length + 1;
  }
  flush();
  return chunks;
}

function parseChunkResult(raw) {
  if (!raw) throw new Error("AI returned an empty chunk response");
  const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  const result = JSON.parse(cleaned);
  const arrayFields = ["files", "features", "fixes", "notes"];
  if (!Array.isArray(result.files) || !result.files.every((item) => typeof item === "string")) {
    throw new Error("invalid chunk files");
  }
  if (typeof result.summary !== "string" || typeof result.breaking !== "boolean") {
    throw new Error("invalid chunk summary");
  }
  for (const field of arrayFields.slice(1)) {
    if (!Array.isArray(result[field]) || !result[field].every((item) => typeof item === "string")) {
      throw new Error(`invalid chunk ${field}`);
    }
  }
  return result;
}

async function completeWithRetry(ai, prompt) {
  try {
    return await ai.complete(prompt);
  } catch (error) {
    try {
      return await ai.complete(prompt);
    } catch {
      throw error;
    }
  }
}

async function completeWithParseRetry(ai, prompt, parse) {
  try {
    return parse(await ai.complete(prompt));
  } catch (error) {
    try {
      return parse(await ai.complete(prompt));
    } catch {
      throw error;
    }
  }
}

async function analyzeChunkWithRetry(ai, prompt) {
  try {
    return parseChunkResult(await ai.complete(prompt));
  } catch (error) {
    try {
      return parseChunkResult(await ai.complete(prompt));
    } catch {
      throw error;
    }
  }
}

export async function analyzeDiff({
  ai,
  metadata,
  context,
  parseFinal,
  threshold = DEFAULT_THRESHOLD,
  chunkSize = DEFAULT_CHUNK_SIZE,
  concurrency = DEFAULT_CONCURRENT_CHUNKS,
  progress,
}) {
  if (context.diff.length <= threshold) {
    progress?.start("Calling AI (single-pass)...");
    const prompt = buildPrompt({ metadata, files: context.files, diff: context.diff });
    const result = parseFinal(await ai.complete(prompt));
    return { result, chunkCount: 1, multiPass: false };
  }

  const chunks = buildChunks(context.sections, chunkSize);
  if (chunks.length === 0) throw new Error("Diff is large but no analyzable sections were found");

  let completedChunks = 0;
  const summaries = await mapWithConcurrency(chunks, concurrency, async (chunk) => {
    const prompt = buildChunkPrompt({
      metadata,
      chunkFiles: chunk.files,
      chunkDiff: chunk.diff,
    });
    const summary = await analyzeChunkWithRetry(ai, prompt);
    completedChunks += 1;
    progress?.update(`Analyzed chunk ${completedChunks}/${chunks.length}...`);
    return summary;
  });

  const reducePrompt = buildReducePrompt({
    metadata,
    diffStat: context.diffStat,
    files: context.files,
    summaries,
  });
  progress?.update("Reducing final analysis...");
  const reduced = await completeWithParseRetry(ai, reducePrompt, parseFinal);
  return {
    result: reduced,
    chunkCount: chunks.length,
    multiPass: true,
  };
}
