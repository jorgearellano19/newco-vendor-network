/**
 * `npm run trace:live -- VN-003`: one live extraction of a fixture packet, trace saved to docs/trace.json.
 * Uses the same adapter + post-validation as the app. Touches no DB. The trace holds no secrets
 * (the CLI runs with safeEnv; the MCP config is replaced by a label).
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.js';
import { createExtractor } from './extractor/index.js';
import { fixturePackets } from './extractor/fixture-adapter.js';
import { postValidate } from './extractor/post-validate.js';

const packetId = process.argv[2];
const packet = fixturePackets().find((p) => p.packet_id === packetId);
if (!packet) {
  console.error(`usage: npm run trace:live -- <packet id>; known: ${fixturePackets().map((p) => p.packet_id).join(', ')}`);
  process.exit(2);
}

const out = path.join(ROOT, 'docs/trace.json');
const extractor = createExtractor({ ...process.env, EXTRACTOR_MODE: 'live' });
try {
  const r = await extractor.extract({ packetId, text: packet.text });
  const draft = postValidate(r.draft, packet.text);
  fs.writeFileSync(out, JSON.stringify({ packet_id: packetId, ok: true, label: `LIVE ${r.model} + prompt ${r.promptVersion}`,
    toolChosenByModel: r.toolChosenByModel, trace: r.trace, draft_after_post_validation: draft }, null, 2) + '\n');
  const calls = (r.trace as any).tool_calls.map((c: any) => c.name.replace('mcp__vendor_tools__', '')).join(' -> ');
  console.log(`ok: ${packetId} model=${r.model} prompt=${r.promptVersion} toolChosenByModel=${r.toolChosenByModel}`);
  console.log(`tool calls: ${calls}`);
  console.log(`flags after post-validation: ${draft.flags.length}; saved ${path.relative(ROOT, out)}`);
} catch (e: any) {
  fs.writeFileSync(out, JSON.stringify({ packet_id: packetId, ok: false, error: e.message, trace: e.trace ?? null }, null, 2) + '\n');
  console.error(`FAILED: ${e.message} (trace saved to ${path.relative(ROOT, out)})`);
  process.exit(1);
}
