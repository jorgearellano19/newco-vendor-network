import express from 'express';
import type { DB } from './db/index.js';
import { authenticate } from './auth.js';

export interface AppDeps { db: DB }

export function createApp({ db }: AppDeps) {
  const app = express();
  app.use(express.json({ limit: '200kb' }));

  // Public: exchange a seeded user id for its seeded session token. No signup, no passwords.
  const tokenFor = db.prepare('SELECT token FROM sessions WHERE user_id = ? LIMIT 1');
  app.post('/api/demo-login', (req, res) => {
    const userId = typeof req.body?.user_id === 'string' ? req.body.user_id : '';
    const row = tokenFor.get(userId) as { token: string } | undefined;
    if (!row) return res.status(404).json({ error: 'unknown_user' });
    res.json({ token: row.token });
  });

  // Everything below requires a session.
  app.use('/api', authenticate(db));
  app.get('/api/me', (req, res) => res.json(req.user));

  app.use('/api', (_req, res) => res.status(404).json({ error: 'not_found' }));
  return app;
}
