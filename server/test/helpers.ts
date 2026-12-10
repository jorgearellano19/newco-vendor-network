import request from 'supertest';
import { openDb } from '../src/db/index.js';
import { seedDb } from '../src/seedData.js';
import { createApp } from '../src/app.js';

/** Fresh in-memory DB + app per test file. */
export function makeTestApp() {
  const db = openDb(':memory:');
  seedDb(db);
  const app = createApp({ db });
  const tokenOf = (userId: string) =>
    (db.prepare('SELECT token FROM sessions WHERE user_id = ?').get(userId) as { token: string }).token;
  const as = (userId: string) => ({ Authorization: `Bearer ${tokenOf(userId)}` });
  return { db, app, api: request(app), as };
}
