// Discovers and applies every SQL migration in /migrations so tests never
// need a hand-maintained file list. Any problem (bad file name, duplicate
// version, empty/unreadable file, SQL that fails) throws a MigrationError and
// no database is returned, so a test can never run on a partial schema.
import { readdir, readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const DEFAULT_MIGRATIONS_DIR = new URL('../../migrations/', import.meta.url);

// <version>_<description>.sql, e.g. 0031_add_widgets.sql
const MIGRATION_NAME = /^(\d{4,})_[A-Za-z0-9][A-Za-z0-9_-]*\.sql$/;

export class MigrationError extends Error {
  constructor(message, { file = null, cause } = {}) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'MigrationError';
    this.file = file;
  }
}

function stripSqlComments(sql) {
  return sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');
}

/**
 * Normalises a directory given as a path string or a file: URL (with or without a
 * trailing slash) into a file: URL that always ends in "/", so that
 * new URL(name, base) resolves *inside* the directory. The caller's URL is not mutated.
 */
export function toDirectoryUrl(dir) {
  let url;
  if (dir instanceof URL) {
    url = new URL(dir.href);
  } else if (typeof dir === 'string' && dir.trim() !== '') {
    url = pathToFileURL(dir);
  } else {
    throw new MigrationError(`Migrations directory must be a path string or file: URL (received ${dir === '' ? 'an empty string' : typeof dir})`);
  }
  if (url.protocol !== 'file:') throw new MigrationError(`Migrations directory must be a file: URL, received ${url.protocol}`);
  url.search = '';
  url.hash = '';
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url;
}

/**
 * Returns [{ version, name, sql }] ordered by numeric version.
 * Only `*.sql` files are considered (same as `wrangler d1 migrations`);
 * every one of them must be valid or discovery fails.
 */
export async function discoverMigrations(dir = DEFAULT_MIGRATIONS_DIR) {
  const base = toDirectoryUrl(dir);
  const location = fileURLToPath(base);
  let entries;
  try {
    entries = await readdir(base, { withFileTypes: true });
  } catch (cause) {
    throw new MigrationError(`Cannot read migrations directory ${location}: ${cause.message}`, { cause });
  }

  const candidates = entries
    .filter((entry) => !entry.isDirectory() && entry.name.toLowerCase().endsWith('.sql'))
    .map((entry) => entry.name);

  const invalidNames = candidates.filter((name) => !MIGRATION_NAME.test(name));
  if (invalidNames.length) {
    throw new MigrationError(
      `Invalid migration file name(s): ${invalidNames.sort().join(', ')}. Expected <number>_<description>.sql (e.g. 0031_add_widgets.sql).`,
      { file: invalidNames[0] }
    );
  }
  if (!candidates.length) throw new MigrationError(`No migration files found in ${location}`);

  const byVersion = new Map();
  for (const name of candidates) {
    const version = Number(MIGRATION_NAME.exec(name)[1]);
    if (!byVersion.has(version)) byVersion.set(version, []);
    byVersion.get(version).push(name);
  }
  const duplicates = [...byVersion.values()].filter((names) => names.length > 1);
  if (duplicates.length) {
    throw new MigrationError(
      `Duplicate migration version(s): ${duplicates.map((names) => names.sort().join(' & ')).join('; ')}`,
      { file: duplicates[0][0] }
    );
  }

  const migrations = [];
  for (const name of candidates) {
    let sql;
    try {
      sql = await readFile(new URL(name, base), 'utf8');
    } catch (cause) {
      throw new MigrationError(`Cannot read migration ${name}: ${cause.message}`, { file: name, cause });
    }
    if (sql.includes('\uFFFD') || sql.includes('\0')) {
      throw new MigrationError(`Migration ${name} is not valid UTF-8 text`, { file: name });
    }
    if (!stripSqlComments(sql).trim()) {
      throw new MigrationError(`Migration ${name} is empty (no SQL statements)`, { file: name });
    }
    migrations.push({ version: Number(MIGRATION_NAME.exec(name)[1]), name, sql });
  }
  return migrations.sort((a, b) => a.version - b.version);
}

/**
 * Executes migrations in order. On the first failure the database is closed
 * (it is partially initialised and must not be used) and the error is rethrown
 * with the failing file name; later migrations are not executed.
 */
export function applyMigrations(db, migrations) {
  for (const migration of migrations) {
    try {
      db.exec(migration.sql);
    } catch (cause) {
      try { db.close(); } catch { /* already closed */ }
      throw new MigrationError(`Migration ${migration.name} failed: ${cause.message}`, { file: migration.name, cause });
    }
  }
  return db;
}

/**
 * Fresh in-memory SQLite database with all migrations applied.
 * `openDatabase` exists so callers/tests can supply (or instrument) the database.
 */
export async function createMigratedDatabase(dir = DEFAULT_MIGRATIONS_DIR, { openDatabase = () => new DatabaseSync(':memory:') } = {}) {
  // Validate first: a bad migration set must fail before any connection is opened.
  // Once opened, applyMigrations closes the connection if any migration fails.
  const migrations = await discoverMigrations(dir);
  return applyMigrations(openDatabase(), migrations);
}
