import type { ExtractInput, ExtractResult, Extractor } from './types.js';
import { createFixtureExtractor } from './fixture-adapter.js';
import { postValidate } from './post-validate.js';
import { createCliExtractor } from './cli-adapter.js';
import { loadPolicy } from '../policy/loadPolicy.js';

export type { Extractor, ExtractInput, ExtractResult } from './types.js';

/** Adapter chosen by EXTRACTOR_MODE (fixture default). Live = CLI + MCP tools; no silent JSON-only fallback. */
export function createExtractor(env = process.env, asOf = loadPolicy().as_of_date): Extractor {
  const mode = env.EXTRACTOR_MODE ?? 'fixture';
  const version = env.PROMPT_VERSION ?? 'v2';
  if (mode === 'fixture') return createFixtureExtractor(version);
  const fail = (msg: string): Extractor => ({ extract: async () => { throw new Error(msg); } });
  if (mode !== 'live') return fail(`EXTRACTOR_MODE=${mode} is not supported`);
  if ((env.LIVE_PROVIDER || 'cli') !== 'cli') return fail(`LIVE_PROVIDER=${env.LIVE_PROVIDER} is not implemented`);
  if ((env.CLI_TOOL_MODE || 'mcp') !== 'mcp') return fail(`CLI_TOOL_MODE=${env.CLI_TOOL_MODE} is not implemented (MCP tool calling works)`);
  return createCliExtractor({
    bin: env.CLI_BIN || 'claude', model: env.LIVE_MODEL || undefined,
    maxTurns: Number(env.CLI_MAX_TURNS || 4), timeoutMs: Number(env.LIVE_TIMEOUT_MS || 90000),
    asOf, defaultVersion: version,
  });
}

export type RunOutcome = { ok: true; result: ExtractResult } | { ok: false; error: string };

/**
 * Wraps any adapter: forced failure, timeout, then post-validation. Never throws:
 * a failure becomes `extraction_error` on the packet and the UI shows the manual form.
 */
export async function runExtraction(extractor: Extractor, input: ExtractInput, env = process.env): Promise<RunOutcome> {
  try {
    if (env.FORCE_EXTRACTOR_FAILURE === 'true') throw new Error('FORCE_EXTRACTOR_FAILURE=true');
    const timeoutMs = Number(env.LIVE_TIMEOUT_MS ?? 90000);
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`extractor timed out after ${timeoutMs} ms`)), timeoutMs); });
    const result = await Promise.race([extractor.extract(input), timeout]).finally(() => clearTimeout(timer));
    return { ok: true, result: { ...result, draft: postValidate(result.draft, input.text) } };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
