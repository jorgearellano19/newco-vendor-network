import fs from 'node:fs';
import { openDb, type DB } from './db/index.js';
import { seedDb } from './seedData.js';

/** Delete the DB file and recreate it (packets are immutable in the DB, so reset = new file). Returns the open DB. */
export function resetDb(dbPath: string): DB {
  for (const suffix of ['', '-wal', '-shm', '-journal']) fs.rmSync(dbPath + suffix, { force: true });
  const db = openDb(dbPath);
  seedDb(db);
  return db;
}

export const tableCounts = (db: DB) => ['users', 'sessions', 'vendors', 'intake_packets'].map(
  (t) => `${t}=${(db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n}`).join(' ');
