/**
 * `npm run demo:prep`: recording setup in one command (see docs/recording-script.md).
 *  1. reset the dev DB (same as `npm run seed`),
 *  2. VN-003 learning data: v1 draft (controlled mistake) -> staff correction -> v2 draft (same flow as `npm run learn`),
 *  3. vendor A submits the injection packet VN-001-INJ.
 * Everything after the reset goes through the HTTP API with demo sessions. Fixture mode only, so the demo is deterministic.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { ROOT, config } from './config.js';
import { createApp } from './app.js';
import { createExtractor } from './extractor/index.js';
import { resetDb, tableCounts } from './resetDb.js';
import { runLearningDemo } from './learning.js';

// The running dev server would keep the deleted DB file open and show stale data.
const running = await fetch(`http://127.0.0.1:${config.port}/api/me`).then(() => true, () => false);
if (running) {
  console.error(`The API is running on port ${config.port}. Stop \`npm run dev\` first, then run demo:prep again.`);
  process.exit(1);
}

const db = resetDb(config.dbPath);
const env = { ...process.env, EXTRACTOR_MODE: 'fixture' };
const app = createApp({ db, extractor: createExtractor({ ...env, PROMPT_VERSION: 'v1' }) });
const server = app.listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
try {
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const r = await runLearningDemo(base.replace(/\/api$/, ''));
  console.log(`VN-003: draft #${r.v1.draft_id} (v1, controlled mistake), ${r.correctionsSaved} correction saved, draft #${r.v2.draft_id} (v2)`);

  const inj = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures/injection_packet.json'), 'utf8'));
  const { token } = await (await fetch(`${base}/demo-login`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ user_id: 'u-vendor-a' }) })).json();
  const res = await fetch(`${base}/vendors/vendor-001/packets`, { method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ source_type: inj.source_type, raw_text: inj.text }) });
  if (res.status !== 201) throw new Error(`injection packet -> ${res.status}`);
  console.log(`VN-001-INJ: submitted by vendor A (${(await res.json()).packet.id})`);
  console.log(`Ready: ${tableCounts(db)}. Next: npm run dev`);
} catch (e) {
  console.error(`demo:prep failed: ${e instanceof Error ? e.message : e}`);
  process.exitCode = 1;
} finally {
  server.close();
  db.close();
}
