/**
 * Live adapter (spec 6.1): spawns the coding-agent CLI headless as a SEPARATE product agent.
 * The model sees only two tools, served by our local stdio MCP server (mcp-tools.ts).
 * Flags verified against `claude --help` (2.1.341); the help lists no max-turns flag,
 * so the turn cap is enforced here by counting assistant turns in the stream and killing the process.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VendorDraft } from '@newco/shared';
import { ROOT } from '../config.js';
import { auditNow } from '../clock.js';
import type { Extractor } from './types.js';

export const TOOL_NAMES = ['mcp__vendor_tools__check_expiry', 'mcp__vendor_tools__submit_vendor_draft'] as const;
const SUBMIT = TOOL_NAMES[1];

export function buildCliArgs({ mcpConfig, model }: { mcpConfig: string; model?: string }): string[] {
  return [
    '-p',                                   // headless print mode, prompt on stdin
    '--output-format', 'stream-json', '--verbose', // every event, captured as the trace
    '--tools', '',                          // no built-in tools at all (no file, shell, web)
    '--allowedTools', TOOL_NAMES.join(','), // only our two MCP tools run without a prompt
    '--mcp-config', mcpConfig,
    '--strict-mcp-config',                  // ignore every other MCP server
    '--restricted',                         // ignore user, project and local settings files
    '--disable-slash-commands',             // no skills or commands
    '--no-session-persistence',
    '--permission-prompts', 'none',         // anything else that would prompt is denied
    ...(model ? ['--model', model] : []),
  ];
}

/** Environment for the product agent: enough to run and use the CLI's own login, no API keys or app config. */
const SAFE_KEYS = ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'TMPDIR', 'TERM', 'CLAUDE_CONFIG_DIR'];
export function safeEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(SAFE_KEYS.filter((k) => env[k] !== undefined).map((k) => [k, env[k] as string]));
}

export interface ToolCall { id: string; name: string; input: unknown; result: string | null; is_error: boolean }
export interface StreamTrace {
  model: string | null; tools: string[]; mcp_servers: unknown; turns: number;
  toolCalls: ToolCall[]; submitted: boolean; result: Record<string, unknown> | null;
  usage: Record<string, number>; rate_limit: unknown;
}

const resultText = (c: unknown): string =>
  typeof c === 'string' ? c : Array.isArray(c) ? c.map((b: any) => (b?.type === 'text' ? b.text : '')).join('') : JSON.stringify(c);

/** Builds the trace from stream-json lines. Tool calls come only from assistant tool_use blocks, i.e. chosen by the model. */
export function parseStream(lines: string[]): StreamTrace {
  const t: StreamTrace = { model: null, tools: [], mcp_servers: null, turns: 0, toolCalls: [], submitted: false, result: null, usage: {}, rate_limit: null };
  const turnIds = new Set<string>();
  const usageByTurn = new Map<string, Record<string, unknown>>(); // last usage seen per assistant message
  for (const line of lines) {
    let m: any;
    try { m = JSON.parse(line); } catch { continue; }
    if (m.type === 'system' && m.subtype === 'init') {
      t.model = m.model ?? null; t.tools = m.tools ?? []; t.mcp_servers = m.mcp_servers ?? null;
    } else if (m.type === 'assistant') {
      const id = m.message?.id ?? `anon-${turnIds.size}`;
      turnIds.add(id);
      if (m.message?.usage) usageByTurn.set(id, m.message.usage);
      for (const b of m.message?.content ?? []) {
        if (b.type === 'tool_use') t.toolCalls.push({ id: b.id, name: b.name, input: b.input, result: null, is_error: false });
      }
    } else if (m.type === 'user') {
      for (const b of m.message?.content ?? []) {
        if (b.type !== 'tool_result') continue;
        const call = t.toolCalls.find((c) => c.id === b.tool_use_id);
        if (call) { call.result = resultText(b.content); call.is_error = b.is_error === true; }
      }
    } else if (m.type === 'rate_limit_event') {
      const { status, rateLimitType, unifiedWindows } = m.rate_limit_info ?? {};
      t.rate_limit = { status, rateLimitType, unifiedWindows };
    } else if (m.type === 'result') {
      const { subtype, stop_reason, num_turns, duration_ms, total_cost_usd, usage, is_error } = m;
      t.result = { subtype, stop_reason, num_turns, duration_ms, total_cost_usd, usage, is_error };
    }
  }
  t.turns = turnIds.size;
  // Token totals over turns, so usage is known even when we stop the CLI before its final result event.
  for (const u of usageByTurn.values()) {
    for (const k of ['input_tokens', 'output_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens']) {
      if (typeof u[k] === 'number') t.usage[k] = (t.usage[k] ?? 0) + (u[k] as number);
    }
  }
  t.submitted = t.toolCalls.some((c) => c.name === SUBMIT && c.result !== null && !c.is_error);
  return t;
}

export interface CliOptions { bin: string; model?: string; maxTurns: number; timeoutMs: number; asOf: string; defaultVersion: string }

export function createCliExtractor(o: CliOptions): Extractor {
  return {
    async extract({ text, promptVersion }) {
      const version = promptVersion ?? o.defaultVersion;
      const prompt = fs.readFileSync(path.join(ROOT, `prompts/extract.${version}.md`), 'utf8');
      // Fresh empty cwd OUTSIDE the repo, so no CLAUDE.md or project settings reach the product agent.
      const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'newco-agent-'));
      const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'newco-out-'));
      if (workDir.startsWith(ROOT)) throw new Error('agent cwd must be outside the repo');
      const draftOut = path.join(outDir, 'draft.json');
      const mcpConfig = JSON.stringify({ mcpServers: { vendor_tools: {
        type: 'stdio',
        command: path.join(ROOT, 'node_modules/.bin/tsx'),
        args: [path.join(ROOT, 'server/src/extractor/mcp-tools.ts')],
        env: { AS_OF_DATE: o.asOf, DRAFT_OUT: draftOut, PATH: process.env.PATH ?? '' },
      } } });
      const args = buildCliArgs({ mcpConfig, model: o.model });
      try {
        const { lines, stopped } = await runCli(o, args, workDir, `${prompt}\n<packet>\n${text}\n</packet>\n`);
        const t = parseStream(lines);
        const trace = {
          timestamp: auditNow(), mode: 'live', provider: 'cli', prompt_version: version, model: t.model,
          command: [o.bin, ...args.map((a) => (a === mcpConfig ? '<mcp-config: vendor_tools stdio server>' : a))],
          cwd: '<fresh empty temp dir outside the repo>',
          tools_available: t.tools, mcp_servers: t.mcp_servers, turns: t.turns, max_turns: o.maxTurns,
          tool_calls: t.toolCalls, stopped,
          // Partial: stream events carry usage from the start of each message, so output tokens are undercounted.
          usage_partial: t.usage, rate_limit: t.rate_limit, result: t.result,
        };
        if (stopped === 'turn_cap') throw Object.assign(new Error(`live: turn cap ${o.maxTurns} exceeded`), { trace });
        if (stopped === 'timeout') throw Object.assign(new Error(`live: timed out after ${o.timeoutMs} ms`), { trace });
        if (!t.submitted || !fs.existsSync(draftOut)) throw Object.assign(new Error('live: model did not call submit_vendor_draft'), { trace });
        const draft = VendorDraft.parse(JSON.parse(fs.readFileSync(draftOut, 'utf8')));
        const toolChosenByModel = t.toolCalls.some((c) => (TOOL_NAMES as readonly string[]).includes(c.name));
        return { draft, mode: 'live', promptVersion: version, model: t.model ?? undefined, simulated: false,
          toolChosenByModel, trace: { ...trace, toolChosenByModel } };
      } finally {
        fs.rmSync(workDir, { recursive: true, force: true });
        fs.rmSync(outDir, { recursive: true, force: true });
      }
    },
  };
}

type Stop = 'submitted' | 'turn_cap' | 'timeout' | null;

/** Runs the CLI, streams stdout lines, and stops it on turn cap, timeout, or right after a successful submit. */
function runCli(o: CliOptions, args: string[], cwd: string, stdin: string): Promise<{ lines: string[]; stopped: Stop }> {
  return new Promise((resolve, reject) => {
    const child = spawn(o.bin, args, { cwd, env: safeEnv(process.env), stdio: ['pipe', 'pipe', 'pipe'] });
    const lines: string[] = [];
    let buf = '';
    let stopped: Stop = null;
    const stop = (why: Stop) => { if (!stopped) { stopped = why; child.kill('SIGTERM'); } };
    const timer = setTimeout(() => stop('timeout'), o.timeoutMs);
    child.stdout.on('data', (chunk: Buffer) => {
      buf += chunk.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        lines.push(buf.slice(0, i)); buf = buf.slice(i + 1);
        const t = parseStream(lines);
        if (t.submitted) stop('submitted');
        else if (t.turns > o.maxTurns) stop('turn_cap');
      }
    });
    let stderr = '';
    child.stderr.on('data', (c: Buffer) => { stderr += c.toString('utf8'); });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (buf.trim()) lines.push(buf);
      if (code !== 0 && !stopped && !lines.some((l) => l.includes('"type":"result"'))) {
        reject(new Error(`live: CLI exited ${code}: ${stderr.slice(0, 500)}`));
      } else resolve({ lines, stopped });
    });
    child.stdin.end(stdin);
  });
}
