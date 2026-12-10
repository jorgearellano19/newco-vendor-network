import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

export type DB = Database.Database;

const SCHEMA = fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

/** Open a DB (file path or ':memory:') and create the schema if it is empty. */
export function openDb(file: string): DB {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('foreign_keys = ON');
  const hasSchema = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='vendors'").get();
  if (!hasSchema) db.exec(SCHEMA);
  return db;
}
