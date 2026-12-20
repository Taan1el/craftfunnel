import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createDatabase } from '../src/db/database.js';
import { initializeSchema, LATEST_SCHEMA_VERSION, getSchemaVersion } from '../src/db/schema.js';

const folders: string[] = [];
function tempFile(name = 'test.db'): string {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'craftfunnel-db-'));
  folders.push(folder);
  return path.join(folder, name);
}
afterEach(() => {
  for (const folder of folders.splice(0)) fs.rmSync(folder, { recursive: true, force: true });
});

// The schema exactly as the release before versioning created it: user_version stays 0.
const SHIPPED_SCHEMA = `
  CREATE TABLE customers (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'lead', mrr_cents INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
  CREATE TABLE experiments (id TEXT PRIMARY KEY, key TEXT UNIQUE NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'running', target_metric TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE variants (id TEXT PRIMARY KEY, experiment_id TEXT NOT NULL, key TEXT NOT NULL, name TEXT NOT NULL, weight INTEGER NOT NULL DEFAULT 50, visitors INTEGER NOT NULL DEFAULT 0, conversions INTEGER NOT NULL DEFAULT 0, FOREIGN KEY (experiment_id) REFERENCES experiments(id) ON DELETE CASCADE, UNIQUE(experiment_id, key));
  CREATE TABLE experiment_allocations (id TEXT PRIMARY KEY, experiment_id TEXT NOT NULL, user_id TEXT NOT NULL, variant_key TEXT NOT NULL, converted INTEGER NOT NULL DEFAULT 0, allocated_at TEXT NOT NULL, converted_at TEXT, FOREIGN KEY (experiment_id) REFERENCES experiments(id) ON DELETE CASCADE, UNIQUE(experiment_id, user_id));
  CREATE TABLE funnel_events (id TEXT PRIMARY KEY, customer_id TEXT NOT NULL, stage TEXT NOT NULL, metadata TEXT, created_at TEXT NOT NULL, FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE);
  CREATE TABLE payment_ledger (id TEXT PRIMARY KEY, customer_id TEXT NOT NULL, stripe_event_id TEXT NOT NULL, event_type TEXT NOT NULL, amount_cents INTEGER NOT NULL, currency TEXT NOT NULL DEFAULT 'EUR', status TEXT NOT NULL, invoice_id TEXT, created_at TEXT NOT NULL, FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE);
  CREATE TABLE processed_webhooks (id TEXT PRIMARY KEY, event_type TEXT NOT NULL, status TEXT NOT NULL, processed_at TEXT NOT NULL);
  INSERT INTO customers VALUES ('cus_old', 'old@example.test', 'Old Customer', 'active', 4900, '2025-01-01T00:00:00.000Z');
  INSERT INTO payment_ledger VALUES ('led_old', 'cus_old', 'evt_old', 'payment_intent.succeeded', 4900, 'EUR', 'settled', NULL, '2025-01-01T00:00:00.000Z');
  INSERT INTO processed_webhooks VALUES ('evt_old', 'payment_intent.succeeded', 'reconciled', '2025-01-01T00:00:00.000Z');
`;

describe('connection settings', () => {
  it('uses WAL, normal synchronous, a 5 second busy timeout and foreign keys on a file database', () => {
    const db = createDatabase(tempFile());
    const pragma = (name: string) => Object.values(db.prepare(`PRAGMA ${name};`).get() as Record<string, unknown>)[0];

    expect(pragma('journal_mode')).toBe('wal');
    expect(pragma('synchronous')).toBe(1);
    expect(pragma('busy_timeout')).toBe(5000);
    expect(pragma('foreign_keys')).toBe(1);
    db.close();
  });

  it('refuses a row that points at a missing parent', () => {
    const db = createDatabase(':memory:');
    initializeSchema(db);
    expect(() => db.prepare("INSERT INTO funnel_events (id, customer_id, stage, created_at) VALUES ('e', 'nobody', 'visited', 'now')").run()).toThrow(/FOREIGN KEY/);
    db.close();
  });
});

describe('schema versions', () => {
  it('creates a new database at the latest version', () => {
    const db = createDatabase(':memory:');
    initializeSchema(db);
    expect(getSchemaVersion(db)).toBe(LATEST_SCHEMA_VERSION);
    db.close();
  });

  it('upgrades a database from the unversioned release without losing rows, and only once', () => {
    const file = tempFile('old.db');
    const old = new DatabaseSync(file);
    old.exec(SHIPPED_SCHEMA);
    expect(getSchemaVersion(old)).toBe(0);
    old.close();

    const db = createDatabase(file);
    initializeSchema(db);
    expect(getSchemaVersion(db)).toBe(LATEST_SCHEMA_VERSION);
    expect(db.prepare('SELECT COUNT(*) AS n FROM payment_ledger').get()).toEqual({ n: 1 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM processed_webhooks').get()).toEqual({ n: 1 });
    const indexes = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as { name: string }[]).map((row) => row.name);
    expect(indexes).toContain('idx_payment_ledger_event');

    initializeSchema(db);
    expect(getSchemaVersion(db)).toBe(LATEST_SCHEMA_VERSION);
    db.close();
  });

  it('refuses a database written by a newer release', () => {
    const file = tempFile('new.db');
    const future = new DatabaseSync(file);
    future.exec(`PRAGMA user_version = ${LATEST_SCHEMA_VERSION + 1};`);
    future.close();

    const db = createDatabase(file);
    expect(() => initializeSchema(db)).toThrow('newer than this server');
    db.close();
  });
});
