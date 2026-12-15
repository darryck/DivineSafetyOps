import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, mkdir, rm, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import {
  DEFAULT_MIGRATIONS_DIR,
  MigrationError,
  discoverMigrations,
  applyMigrations,
  createMigratedDatabase,
  toDirectoryUrl
} from './helpers/migrations.js';

async function withMigrationDir(files, fn) {
  const dir = await mkdtemp(join(tmpdir(), 'migrations-test-'));
  try {
    for (const [name, sql] of Object.entries(files)) await writeFile(join(dir, name), sql);
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// DatabaseSync#isOpen only exists in newer Node releases (package.json requires >=22.13.0),
// so probe the connection instead. Every supported Node version reports use of a closed
// database as Error{ code: 'ERR_INVALID_STATE', message: 'database is not open' }. Only that
// specific error means "closed"; anything else (locked, I/O, bad argument, ...) is unrelated
// and is rethrown so it can't be mistaken for a closed connection.
function isDatabaseOpen(db) {
  try {
    db.exec('SELECT 1');
    return true;
  } catch (err) {
    if (err?.code === 'ERR_INVALID_STATE' && /database is not open/i.test(err.message)) return false;
    throw err;
  }
}

const tableNames = (db) => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((r) => r.name);

test('every .sql file in the real migrations directory is discovered, in numeric order', async () => {
  const onDisk = (await readdir(DEFAULT_MIGRATIONS_DIR)).filter((n) => n.endsWith('.sql'));
  const found = await discoverMigrations();
  assert.ok(found.length > 0);
  assert.deepEqual(found.map((m) => m.name).sort(), onDisk.sort());
  const versions = found.map((m) => m.version);
  assert.deepEqual(versions, [...versions].sort((a, b) => a - b));
  assert.equal(new Set(versions).size, versions.length);
});

test('the real migrations apply cleanly to a fresh database', async () => {
  const db = await createMigratedDatabase();
  try {
    assert.ok(tableNames(db).length > 0);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    db.close();
  }
});

test('a newly added migration is picked up automatically and run in version order', async () => {
  await withMigrationDir({
    // Deliberately created out of order; 0010 must sort after 0002 (numeric, not creation/lexical accident).
    '0010_third.sql': 'ALTER TABLE widgets ADD COLUMN color TEXT;',
    '0001_first.sql': 'CREATE TABLE widgets (id INTEGER PRIMARY KEY);',
    '0002_second.sql': 'ALTER TABLE widgets ADD COLUMN name TEXT;',
    'notes.txt': 'not a migration, ignored'
  }, async (dir) => {
    const migrations = await discoverMigrations(dir);
    assert.deepEqual(migrations.map((m) => m.name), ['0001_first.sql', '0002_second.sql', '0010_third.sql']);
    const db = await createMigratedDatabase(dir);
    try {
      assert.deepEqual(db.prepare('PRAGMA table_info(widgets)').all().map((c) => c.name), ['id', 'name', 'color']);
    } finally {
      db.close();
    }
  });
});

test('numeric ordering is used when version widths differ', async () => {
  await withMigrationDir({
    '10000_later.sql': 'SELECT 1;',
    '9999_earlier.sql': 'SELECT 1;'
  }, async (dir) => {
    assert.deepEqual((await discoverMigrations(dir)).map((m) => m.name), ['9999_earlier.sql', '10000_later.sql']);
  });
});

test('duplicate migration versions are rejected', async () => {
  await withMigrationDir({
    '0001_init.sql': 'CREATE TABLE a (id INTEGER);',
    '0002_one.sql': 'CREATE TABLE b (id INTEGER);',
    '0002_two.sql': 'CREATE TABLE c (id INTEGER);'
  }, async (dir) => {
    await assert.rejects(discoverMigrations(dir), (err) => {
      assert.ok(err instanceof MigrationError);
      assert.match(err.message, /Duplicate migration version/);
      assert.match(err.message, /0002_one\.sql/);
      assert.match(err.message, /0002_two\.sql/);
      return true;
    });
    await assert.rejects(createMigratedDatabase(dir), MigrationError);
  });
});

test('duplicate versions are detected even when zero-padding differs', async () => {
  await withMigrationDir({
    '0005_a.sql': 'SELECT 1;',
    '00005_b.sql': 'SELECT 1;'
  }, async (dir) => {
    await assert.rejects(discoverMigrations(dir), /Duplicate migration version/);
  });
});

test('invalid migration file names are rejected instead of silently skipped', async () => {
  for (const bad of ['init.sql', '1_short.sql', '0003-dash.sql', '0003_.sql', '0003_upper.SQL', '0003_x.sql.bak.sql', '0003 space.sql']) {
    await withMigrationDir({ '0001_ok.sql': 'SELECT 1;', [bad]: 'SELECT 1;' }, async (dir) => {
      await assert.rejects(discoverMigrations(dir), (err) => {
        assert.ok(err instanceof MigrationError, bad);
        assert.match(err.message, /Invalid migration file name/);
        assert.ok(err.message.includes(bad), `message should name ${bad}`);
        return true;
      });
    });
  }
});

test('empty, comment-only and non-text migration files are rejected', async () => {
  const cases = {
    '0002_empty.sql': '',
    '0002_blank.sql': '  \n\t\n',
    '0002_comments.sql': '-- nothing here\n/* still nothing */\n',
    '0002_binary.sql': Buffer.from([0xff, 0xfe, 0x00, 0x41])
  };
  for (const [name, content] of Object.entries(cases)) {
    await withMigrationDir({ '0001_ok.sql': 'SELECT 1;', [name]: content }, async (dir) => {
      await assert.rejects(discoverMigrations(dir), (err) => {
        assert.ok(err instanceof MigrationError, name);
        assert.equal(err.file, name);
        return true;
      });
    });
  }
});

test('a missing or empty migrations directory is an error', async () => {
  await assert.rejects(discoverMigrations(join(tmpdir(), 'does-not-exist-migrations')), MigrationError);
  await withMigrationDir({ 'README.md': 'no sql here' }, async (dir) => {
    await assert.rejects(discoverMigrations(dir), /No migration files found/);
  });
});

test('directories named like migrations are not treated as migration files', async () => {
  await withMigrationDir({ '0001_ok.sql': 'SELECT 1;' }, async (dir) => {
    await mkdir(join(dir, '0002_folder.sql'));
    assert.deepEqual((await discoverMigrations(dir)).map((m) => m.name), ['0001_ok.sql']);
  });
});

// Wraps a real in-memory database and records every migration SQL string handed to exec().
function recordingDatabase() {
  const real = new DatabaseSync(':memory:');
  const attempted = [];
  let closed = false;
  return {
    attempted,
    get closed() { return closed; },
    exec(sql) { attempted.push(sql); return real.exec(sql); },
    close() {
      if (closed) return;
      closed = true;
      real.close();
    }
  };
}

const FAILING_SET = {
  '0001_ok.sql': 'CREATE TABLE first_table (id INTEGER PRIMARY KEY);',
  '0002_broken.sql': 'CREATE TABLE second_table (id INTEGER PRIMARY KEY);\nINSERT INTO missing_table VALUES (1);',
  '0003_never.sql': 'CREATE TABLE third_table (id INTEGER PRIMARY KEY);',
  '0004_never_either.sql': 'CREATE TABLE fourth_table (id INTEGER PRIMARY KEY);'
};

test('a failing migration aborts, names the file and closes the database', async () => {
  await withMigrationDir(FAILING_SET, async (dir) => {
    const migrations = await discoverMigrations(dir);
    const db = new DatabaseSync(':memory:');
    assert.throws(() => applyMigrations(db, migrations), (err) => {
      assert.ok(err instanceof MigrationError);
      assert.equal(err.file, '0002_broken.sql');
      assert.match(err.message, /0002_broken\.sql failed/);
      assert.ok(err.cause, 'original SQLite error is preserved as cause');
      return true;
    });
    // The partially initialised database must be unusable.
    assert.equal(isDatabaseOpen(db), false);
  });
});

test('no migration after a failed one is ever attempted (applyMigrations)', async () => {
  await withMigrationDir(FAILING_SET, async (dir) => {
    const migrations = await discoverMigrations(dir);
    const db = recordingDatabase();
    try {
      assert.throws(() => applyMigrations(db, migrations), (err) => err instanceof MigrationError && err.file === '0002_broken.sql');
      assert.deepEqual(db.attempted, [FAILING_SET['0001_ok.sql'], FAILING_SET['0002_broken.sql']]);
      assert.ok(!db.attempted.includes(FAILING_SET['0003_never.sql']));
      assert.ok(!db.attempted.includes(FAILING_SET['0004_never_either.sql']));
      assert.equal(db.closed, true);
    } finally {
      db.close(); // idempotent; no leak even if an assertion fails
    }
  });
});

test('no migration after a failed one is ever attempted (createMigratedDatabase)', async () => {
  await withMigrationDir(FAILING_SET, async (dir) => {
    const db = recordingDatabase();
    try {
      await assert.rejects(createMigratedDatabase(dir, { openDatabase: () => db }), (err) => err instanceof MigrationError && err.file === '0002_broken.sql');
      assert.equal(db.attempted.length, 2);
      assert.equal(db.attempted.at(-1), FAILING_SET['0002_broken.sql']);
      assert.equal(db.closed, true);
    } finally {
      db.close(); // idempotent; no leak even if an assertion fails
    }
  });
});

test('a failure in the first migration attempts nothing else', async () => {
  await withMigrationDir({ '0001_bad.sql': 'CREATE TABL oops;', '0002_after.sql': 'CREATE TABLE after_table (id INTEGER);' }, async (dir) => {
    const db = recordingDatabase();
    try {
      await assert.rejects(createMigratedDatabase(dir, { openDatabase: () => db }), (err) => err.file === '0001_bad.sql');
      assert.deepEqual(db.attempted, ['CREATE TABL oops;']);
      assert.equal(db.closed, true);
    } finally {
      db.close(); // idempotent; no leak even if an assertion fails
    }
  });
});

test('invalid or duplicate files fail discovery before any migration is attempted', async () => {
  for (const files of [
    { '0001_ok.sql': 'SELECT 1;', 'bad name.sql': 'SELECT 1;' },
    { '0001_ok.sql': 'SELECT 1;', '0001_dup.sql': 'SELECT 1;' }
  ]) {
    await withMigrationDir(files, async (dir) => {
      const db = recordingDatabase();
      try {
        await assert.rejects(createMigratedDatabase(dir, { openDatabase: () => db }), MigrationError);
        assert.deepEqual(db.attempted, []);
        // Validation fails before the helper opens a connection, so it never touches (or closes) this
        // one; the test owns it and must close it.
        assert.equal(db.closed, false);
      } finally {
        db.close();
      }
    });
  }
});

test('the failed-migration error is raised for the first failing file even if later files are also broken', async () => {
  await withMigrationDir({ '0001_ok.sql': 'SELECT 1;', '0002_bad.sql': 'NOT SQL;', '0003_bad.sql': 'ALSO NOT SQL;' }, async (dir) => {
    await assert.rejects(createMigratedDatabase(dir), (err) => err.file === '0002_bad.sql');
  });
});

test('test suites and scripts share the migration helper instead of re-implementing discovery', async () => {
  const root = new URL('../', import.meta.url);
  const offenders = [];
  for (const folder of ['tests', 'scripts']) {
    for (const name of await readdir(new URL(`${folder}/`, root))) {
      if (!/\.(m?js|cjs)$/.test(name) || name === 'migrations.test.js') continue;
      const source = await readFile(new URL(`${folder}/${name}`, root), 'utf8');
      const listsMigrations = /readdir/.test(source) && /migrations/.test(source);
      const execsMigrationSql = /\.exec\(\s*(await\s+)?readFile\([^)]*migrations/.test(source);
      if (listsMigrations || execsMigrationSql) offenders.push(`${folder}/${name}`);
    }
  }
  assert.deepEqual(offenders, []);
  for (const rel of ['tests/integration.test.js', 'scripts/http-smoke.mjs']) {
    assert.match(await readFile(new URL(rel, root), 'utf8'), /helpers\/migrations\.js/, `${rel} must use the shared helper`);
  }
});

test('SQL syntax errors and constraint failures both abort the run', async () => {
  for (const sql of ['CREATE TABL oops (id INTEGER);', 'CREATE TABLE t (id INTEGER PRIMARY KEY);\nINSERT INTO t VALUES (1);\nINSERT INTO t VALUES (1);']) {
    await withMigrationDir({ '0001_bad.sql': sql, '0002_after.sql': 'CREATE TABLE after_table (id INTEGER);' }, async (dir) => {
      await assert.rejects(createMigratedDatabase(dir), (err) => err instanceof MigrationError && err.file === '0001_bad.sql');
    });
  }
});

// ---- directory argument handling -------------------------------------------------------------

test('directories are handled identically as strings or URLs, with or without a trailing slash', async () => {
  await withMigrationDir({
    '0002_second.sql': 'ALTER TABLE widgets ADD COLUMN name TEXT;',
    '0001_first.sql': 'CREATE TABLE widgets (id INTEGER PRIMARY KEY);'
  }, async (dir) => {
    const noSlash = dir.replace(/\/+$/, '');
    const forms = {
      'string': noSlash,
      'string with trailing slash': `${noSlash}/`,
      'URL': pathToFileURL(noSlash),
      'URL with trailing slash': pathToFileURL(`${noSlash}/`),
      'URL with query/hash': new URL(`${pathToFileURL(noSlash).href}?x=1#y`)
    };
    for (const [label, form] of Object.entries(forms)) {
      const found = await discoverMigrations(form);
      assert.deepEqual(found.map((m) => m.name), ['0001_first.sql', '0002_second.sql'], label);
      const db = await createMigratedDatabase(form);
      try {
        assert.deepEqual(db.prepare('PRAGMA table_info(widgets)').all().map((c) => c.name), ['id', 'name'], label);
      } finally {
        db.close();
      }
    }
  });
});

test('toDirectoryUrl always yields a file: URL ending in a slash and does not mutate its input', () => {
  const input = new URL('file:///tmp/some-migrations');
  const before = input.href;
  assert.equal(toDirectoryUrl(input).href, 'file:///tmp/some-migrations/');
  assert.equal(input.href, before);
  assert.equal(toDirectoryUrl('/tmp/some-migrations').href, 'file:///tmp/some-migrations/');
  assert.equal(toDirectoryUrl('/tmp/some-migrations/').href, 'file:///tmp/some-migrations/');
  assert.equal(toDirectoryUrl(new URL('file:///tmp/some-migrations/')).href, 'file:///tmp/some-migrations/');
});

test('relative string paths resolve against the working directory, like URL-based ones', async () => {
  await withMigrationDir({ '0001_first.sql': 'SELECT 1;' }, async (dir) => {
    const relative = (await import('node:path')).relative(process.cwd(), dir);
    assert.deepEqual((await discoverMigrations(relative)).map((m) => m.name), ['0001_first.sql']);
    assert.deepEqual((await discoverMigrations(`${relative}/`)).map((m) => m.name), ['0001_first.sql']);
  });
});

test('unusable directory arguments are rejected with a MigrationError', async () => {
  for (const bad of ['', '   ', undefined, null, 42, new URL('https://example.com/migrations/')]) {
    await assert.rejects(discoverMigrations(bad === undefined ? null : bad), MigrationError, String(bad));
  }
  // a file, not a directory, with and without trailing slash
  await withMigrationDir({ '0001_first.sql': 'SELECT 1;' }, async (dir) => {
    await assert.rejects(discoverMigrations(join(dir, '0001_first.sql')), MigrationError);
    await assert.rejects(discoverMigrations(new URL(`${pathToFileURL(join(dir, '0001_first.sql')).href}/`)), MigrationError);
  });
});

// ---- no leaked database connections ----------------------------------------------------------

// Hands out real in-memory databases and remembers each so tests can assert they are all closed.
function trackedOpener() {
  const opened = [];
  return {
    opened,
    openDatabase() {
      const db = new DatabaseSync(':memory:');
      opened.push(db);
      return db;
    }
  };
}

test('discovery failures never open a database connection', async () => {
  const cases = [
    { '0001_ok.sql': 'SELECT 1;', 'bad name.sql': 'SELECT 1;' },
    { '0001_ok.sql': 'SELECT 1;', '0001_dup.sql': 'SELECT 1;' },
    { '0001_ok.sql': 'SELECT 1;', '0002_empty.sql': '' },
    {}
  ];
  for (const files of cases) {
    await withMigrationDir(files, async (dir) => {
      const tracker = trackedOpener();
      await assert.rejects(createMigratedDatabase(dir, tracker), MigrationError);
      assert.equal(tracker.opened.length, 0);
    });
  }
  const tracker = trackedOpener();
  await assert.rejects(createMigratedDatabase(join(tmpdir(), 'no-such-migrations-dir'), tracker), MigrationError);
  await assert.rejects(createMigratedDatabase('', tracker), MigrationError);
  assert.equal(tracker.opened.length, 0);
});

test('a migration that fails to execute leaves no open connection', async () => {
  for (const sql of ['CREATE TABL oops;', 'CREATE TABLE t (id INTEGER PRIMARY KEY);\nINSERT INTO nope VALUES (1);']) {
    await withMigrationDir({ '0001_ok.sql': 'CREATE TABLE a (id INTEGER);', '0002_bad.sql': sql, '0003_after.sql': 'SELECT 1;' }, async (dir) => {
      const tracker = trackedOpener();
      await assert.rejects(createMigratedDatabase(dir, tracker), (err) => err instanceof MigrationError && err.file === '0002_bad.sql');
      assert.equal(tracker.opened.length, 1);
      assert.ok(tracker.opened.every((db) => !isDatabaseOpen(db)), 'every opened database must be closed');
    });
  }
});

test('a successful run hands back exactly one open connection', async () => {
  await withMigrationDir({ '0001_ok.sql': 'CREATE TABLE a (id INTEGER);' }, async (dir) => {
    const tracker = trackedOpener();
    const db = await createMigratedDatabase(dir, tracker);
    try {
      assert.equal(tracker.opened.length, 1);
      assert.equal(tracker.opened[0], db);
      assert.equal(isDatabaseOpen(db), true);
    } finally {
      db.close();
    }
  });
});

test('the database is closed exactly once on failure, and a throwing close() does not mask the migration error', async () => {
  const migrations = [{ version: 1, name: '0001_bad.sql', sql: 'NOT SQL;' }];
  let closeCalls = 0;
  const db = { exec() { throw new Error('boom'); }, close() { closeCalls += 1; } };
  assert.throws(() => applyMigrations(db, migrations), (err) => err instanceof MigrationError && /boom/.test(err.message));
  assert.equal(closeCalls, 1);

  const stubborn = { exec() { throw new Error('boom'); }, close() { throw new Error('close failed'); } };
  assert.throws(() => applyMigrations(stubborn, migrations), (err) => err instanceof MigrationError && err.file === '0001_bad.sql' && /boom/.test(err.message));
});

test('applyMigrations with no failing migration does not close the database', () => {
  const db = new DatabaseSync(':memory:');
  try {
    applyMigrations(db, [{ version: 1, name: '0001_ok.sql', sql: 'CREATE TABLE a (id INTEGER);' }]);
    assert.equal(isDatabaseOpen(db), true);
  } finally {
    db.close();
  }
});

test('isDatabaseOpen only reports "closed" for the closed-database error and rethrows anything else', () => {
  const real = new DatabaseSync(':memory:');
  assert.equal(isDatabaseOpen(real), true);
  real.close();
  assert.equal(isDatabaseOpen(real), false);

  const failingWith = (err) => ({ exec() { throw err; } });
  const unrelated = [
    Object.assign(new Error('database is locked'), { code: 'ERR_SQLITE_ERROR' }),
    new Error('disk I/O error'),
    new TypeError('The "sql" argument must be a string.'),
    // right code, wrong reason
    Object.assign(new Error('some other invalid state'), { code: 'ERR_INVALID_STATE' }),
    // right text, no code
    new Error('database is not open')
  ];
  for (const err of unrelated) {
    assert.throws(() => isDatabaseOpen(failingWith(err)), (thrown) => thrown === err, err.message);
  }
  assert.equal(isDatabaseOpen(failingWith(Object.assign(new Error('database is not open'), { code: 'ERR_INVALID_STATE' }))), false);
});
