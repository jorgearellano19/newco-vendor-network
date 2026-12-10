/**
 * `npm run learn`: runs the learning demo against the dev DB (data/app.db) through the real HTTP routes,
 * on an in-process server with PROMPT_VERSION=v1 for the vendor's submission. Run `npm run seed` first for a clean demo.
 * Output is printed and saved to docs/learning.txt (live: docs/learning.live.txt). EXTRACTOR_MODE=live works too (v1/v2 become real model runs).
 */
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { ROOT, config } from './config.js';
import { openDb } from './db/index.js';
import { createApp } from './app.js';
import { createExtractor } from './extractor/index.js';
import { runLearningDemo, formatLearning } from './learning.js';

const db = openDb(config.dbPath);
if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'vendors'").get()) {
  console.error('No seeded DB found. Run `npm run seed` first.');
  process.exit(1);
}
const app = createApp({ db, extractor: createExtractor({ ...process.env, PROMPT_VERSION: 'v1' }) });
const server = app.listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
try {
  const { port } = server.address() as AddressInfo;
  const out = formatLearning(await runLearningDemo(`http://127.0.0.1:${port}`));
  console.log(out);
  const file = process.env.EXTRACTOR_MODE === 'live' ? 'docs/learning.live.txt' : 'docs/learning.txt';
  fs.writeFileSync(path.join(ROOT, file), out + '\n');
  console.log(`\nsaved ${file} (DB: ${path.relative(ROOT, config.dbPath)})`);
} catch (e) {
  console.error(`learning demo failed: ${e instanceof Error ? e.message : e}`);
  process.exitCode = 1;
} finally {
  server.close();
  db.close();
}
