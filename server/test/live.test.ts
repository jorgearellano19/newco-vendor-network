import { describe, it, expect } from 'vitest';
import { checkExpiry } from '../src/policy/checkExpiry.js';
import { buildCliArgs, safeEnv, parseStream, TOOL_NAMES } from '../src/extractor/cli-adapter.js';

const AS_OF = '2026-12-08';

describe('check_expiry (pure, policy as_of_date, inclusive)', () => {
  it('a date before as_of is expired', () => {
    expect(checkExpiry('2026-12-07', AS_OF)).toEqual({ status: 'expired', days_from_as_of: -1 });
  });
  it('expiry on as_of is still valid (inclusive)', () => {
    expect(checkExpiry('2026-12-08', AS_OF)).toEqual({ status: 'valid', days_from_as_of: 0 });
  });
  it('a later date is valid', () => {
    expect(checkExpiry('2027-01-07', AS_OF)).toEqual({ status: 'valid', days_from_as_of: 30 });
  });
  it.each(['', '12/31/2026', '2026-02-30', '2026-13-01', 'tomorrow'])('"%s" is invalid', (d) => {
    expect(checkExpiry(d, AS_OF)).toEqual({ status: 'invalid', days_from_as_of: null });
  });
});

describe('CLI command (flags taken from `claude --help`, v2.1.341)', () => {
  const args = buildCliArgs({ mcpConfig: '{"mcpServers":{}}', model: undefined });
  const valueOf = (flag: string) => args[args.indexOf(flag) + 1];

  it('is headless print mode with streamed JSON', () => {
    expect(args).toContain('-p');
    expect(valueOf('--output-format')).toBe('stream-json');
    expect(args).toContain('--verbose');
  });
  it('disables every built-in tool and allows only the two MCP tools', () => {
    expect(valueOf('--tools')).toBe('');
    expect(valueOf('--allowedTools')).toBe(TOOL_NAMES.join(','));
    expect(TOOL_NAMES).toEqual(['mcp__vendor_tools__check_expiry', 'mcp__vendor_tools__submit_vendor_draft']);
  });
  it('uses only our MCP config and ignores user/project settings', () => {
    expect(args).toContain('--strict-mcp-config');
    expect(args).toContain('--restricted');
    expect(args).toContain('--disable-slash-commands');
    expect(valueOf('--permission-prompts')).toBe('none');
  });
  it('passes the model only when set', () => {
    expect(args).not.toContain('--model');
    const withModel = buildCliArgs({ mcpConfig: '{}', model: 'sonnet' });
    expect(withModel[withModel.indexOf('--model') + 1]).toBe('sonnet');
  });
});

describe('product agent environment has no secrets', () => {
  it('keeps only what the CLI needs to run and log in', () => {
    const env = safeEnv({ PATH: '/bin', HOME: '/h', ANTHROPIC_API_KEY: 'sk-x', OPENAI_API_KEY: 'x', DB_PATH: 'x', CLAUDECODE: '1', LANG: 'C' });
    expect(env).toEqual({ PATH: '/bin', HOME: '/h', LANG: 'C' });
  });
});

describe('parseStream (trace from stream-json lines)', () => {
  const lines = [
    { type: 'system', subtype: 'init', model: 'm1', tools: TOOL_NAMES, mcp_servers: [{ name: 'vendor_tools', status: 'connected' }] },
    { type: 'assistant', message: { id: 'a1', usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'tool_use', id: 't1', name: TOOL_NAMES[0], input: { expires_on: '2026-11-30' } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: '{"status":"expired"}' }] }] } },
    { type: 'assistant', message: { id: 'a2', usage: { input_tokens: 20, output_tokens: 7 }, content: [{ type: 'tool_use', id: 't2', name: TOOL_NAMES[1], input: { fields: [] } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't2', content: 'accepted' }] } },
  ].map((x) => JSON.stringify(x));

  it('lists tool calls in order with their results and counts turns', () => {
    const t = parseStream(lines);
    expect(t.model).toBe('m1');
    expect(t.turns).toBe(2);
    expect(t.toolCalls.map((c) => [c.name, c.is_error])).toEqual([[TOOL_NAMES[0], false], [TOOL_NAMES[1], false]]);
    expect(t.toolCalls[0].result).toBe('{"status":"expired"}');
    expect(t.submitted).toBe(true);
    expect(t.usage).toEqual({ input_tokens: 30, output_tokens: 12 });
  });
  it('ignores non-JSON lines', () => {
    expect(parseStream(['not json', ...lines]).toolCalls).toHaveLength(2);
  });
  it('a submit that returned an error does not count as submitted', () => {
    const bad = [...lines.slice(0, 4), JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't2', is_error: true, content: 'invalid' }] } })];
    expect(parseStream(bad).submitted).toBe(false);
  });
});
