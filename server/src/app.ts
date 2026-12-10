import express from 'express';
import type { DB } from './db/index.js';
import { authenticate } from './auth.js';
import { loadPolicy, type Policy } from './policy/loadPolicy.js';
import { createExtractor, type Extractor } from './extractor/index.js';
import { vendorRoutes } from './routes/vendors.js';
import { reviewRoutes } from './routes/review.js';

export interface AppDeps { db: DB; policy?: Policy; extractor?: Extractor }

export function createApp({ db, policy = loadPolicy(), extractor = createExtractor() }: AppDeps) {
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
  app.use('/api', vendorRoutes(db, policy, extractor));
  app.use('/api', reviewRoutes(db, policy));

  app.use('/api', (_req, res) => res.status(404).json({ error: 'not_found' }));
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error(err);
    res.status(500).json({ error: 'internal_error' });
  });
  return app;
}
