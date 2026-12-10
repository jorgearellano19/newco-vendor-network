import type { NextFunction, Request, Response } from 'express';
import type { Me } from '@newco/shared';
import type { DB } from './db/index.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express { interface Request { user?: Me } }
}

/** 401 unless a valid `Authorization: Bearer <token>` maps to a seeded session. */
export function authenticate(db: DB) {
  const lookup = db.prepare(
    'SELECT u.id, u.role, u.name, u.vendor_id FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?',
  );
  return (req: Request, res: Response, next: NextFunction) => {
    const m = /^Bearer (\S+)$/.exec(req.get('authorization') ?? '');
    const user = m ? (lookup.get(m[1]) as Me | undefined) : undefined;
    if (!user) return res.status(401).json({ error: 'unauthenticated' });
    req.user = user;
    next();
  };
}

/** 403 unless the session role is staff. */
export function requireStaff(req: Request, res: Response, next: NextFunction) {
  if (req.user?.role !== 'staff') return res.status(403).json({ error: 'forbidden' });
  next();
}

/**
 * Guard for /vendors/:id routes. Ownership check FIRST (vendor -> 403 for any other id, existing or not),
 * then 404 for unknown ids, so existence never leaks across vendors.
 * vendor_id comes only from the route + session, never from a request body or packet text.
 */
export function authorizeVendor(db: DB) {
  const exists = db.prepare('SELECT 1 FROM vendors WHERE id = ?');
  return (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
    const user = req.user!;
    if (user.role !== 'staff' && user.vendor_id !== req.params.id) return res.status(403).json({ error: 'forbidden' });
    if (!exists.get(req.params.id)) return res.status(404).json({ error: 'not_found' });
    next();
  };
}
