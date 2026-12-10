import { fileURLToPath } from 'node:url';
import path from 'node:path';

// Repo root = two levels above server/src.
export const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));

// Load .env from the repo root if present (Node built-in, no dotenv dependency).
try { process.loadEnvFile(path.join(ROOT, '.env')); } catch { /* fixture defaults apply */ }

export const config = {
  port: Number(process.env.API_PORT ?? 3001),
  dbPath: path.resolve(ROOT, process.env.DB_PATH ?? './data/app.db'),
};
