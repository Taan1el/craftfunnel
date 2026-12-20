import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

/** Settings every connection needs. Foreign keys and the busy timeout are per connection, not stored in the file. */
export function applyPragmas(db: DatabaseSync, inMemory: boolean): void {
  // The timeout goes first so the journal mode switch waits for a lock instead of failing.
  db.exec('PRAGMA busy_timeout = 5000;');
  if (!inMemory) {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = NORMAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');
}

export function createDatabase(dbPath?: string): DatabaseSync {
  const finalPath = dbPath || process.env.DB_PATH || './data/craftfunnel.db';
  const inMemory = finalPath === ':memory:';

  if (!inMemory) {
    const dir = path.dirname(path.resolve(finalPath));
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new DatabaseSync(finalPath);
  applyPragmas(db, inMemory);
  return db;
}
