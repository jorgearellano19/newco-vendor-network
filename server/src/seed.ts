// `npm run seed`: delete the DB file and recreate it (packets are immutable in the DB, so reset = new file).
import fs from 'node:fs';
import { config } from './config.js';
import { openDb } from './db/index.js';
import { seedDb } from './seedData.js';

for (const suffix of ['', '-wal', '-shm', '-journal']) fs.rmSync(config.dbPath + suffix, { force: true });
const db = openDb(config.dbPath);
seedDb(db);
const counts = ['users', 'sessions', 'vendors', 'intake_packets'].map(
  (t) => `${t}=${(db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n}`,
);
console.log(`Seeded ${config.dbPath}: ${counts.join(' ')}`);
db.close();
