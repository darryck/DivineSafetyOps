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

test('migration 0031 carries existing training files and records forward unchanged', async () => {
  const migrations = await discoverMigrations();
  const db = applyMigrations(new DatabaseSync(':memory:'), migrations.filter((m) => m.version <= 30));
  db.exec(`
    INSERT INTO users (id,email,name,password_hash,password_salt) VALUES ('u','u@example.com','U','h','s');
    INSERT INTO organizations (id,name,slug) VALUES ('o','Org','org');
    INSERT INTO training_courses (id,organization_id,title,created_by_user_id) VALUES ('c','o','Course','u');
    INSERT INTO training_course_materials (id,organization_id,course_id,title,version_label,object_key,file_name,content_type,size_bytes,uploaded_by_user_id,uploaded_at)
      VALUES ('m','o','c','Deck','Rev 7','key','deck.pdf','application/pdf',10,'u','2026-01-02 03:04:05');
    INSERT INTO tasks (id,organization_id,title,category,source_type,assigned_to_user_id,created_by_user_id) VALUES ('t','o','Training','TRAINING','TRAINING_ASSIGNMENT','u','u');
    INSERT INTO training_assignments (id,organization_id,course_id,employee_user_id,task_id,status,score) VALUES ('a','o','c','u','t','VERIFIED',88);
    INSERT INTO employee_certifications (id,organization_id,user_id,title,credential_number,created_by_user_id) VALUES ('x','o','u','External A','SAME','u'),('y','o','u','External B','SAME','u');
  `);
  applyMigrations(db, migrations.filter((m) => m.version === 31));
  const revision = db.prepare('SELECT * FROM training_material_revisions').all();
  assert.equal(revision.length, 1);
  assert.deepEqual([revision[0].material_id, revision[0].revision_number, revision[0].version_label, revision[0].object_key, revision[0].created_at], ['m', 1, 'Rev 7', 'key', '2026-01-02 03:04:05']);
  assert.equal(db.prepare('SELECT current_revision_id AS id FROM training_course_materials').get().id, revision[0].id);
  assert.deepEqual({ ...db.prepare('SELECT status, score, training_cycle FROM training_assignments').get() }, { status: 'VERIFIED', score: 88, training_cycle: 1 });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM employee_certifications WHERE issued_at IS NULL').get().n, 2, 'existing credentials are not turned into issued certificates');
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  db.close();
});

test('migration 0032 renames duplicate titles, moves each quiz and its attempts intact, and seeds lists from existing records', async () => {
  const migrations = await discoverMigrations();
  const db = applyMigrations(new DatabaseSync(':memory:'), migrations.filter((m) => m.version <= 31));
  db.exec(`
    PRAGMA foreign_keys = ON;
    INSERT INTO users (id,email,name,password_hash,password_salt) VALUES ('u','u@example.com','U','h','s');
    INSERT INTO organizations (id,name,slug) VALUES ('o','Org','org'),('o2','Org 2','org2');
    INSERT INTO facilities (id,organization_id,name) VALUES ('f','o','Plant');
    INSERT INTO training_courses (id,organization_id,title,category,created_by_user_id,created_at) VALUES
      ('c1','o','Test','SAFETY','u','2026-01-01'),('c2','o','test ','Widgets','u','2026-01-02'),('c3','o','Test (2)','OSHA','u','2026-01-03'),('c4','o2','Test','OSHA','u','2026-01-01');
    INSERT INTO training_course_materials (id,organization_id,course_id,title,object_key,file_name,content_type,size_bytes,uploaded_at,current_revision_id) VALUES
      ('m2','o','c1','B','k2','b.pdf','application/pdf',1,'2026-01-02','r2'),('m1','o','c1','A','k1','a.pdf','application/pdf',1,'2026-01-01','r1');
    INSERT INTO tasks (id,organization_id,title,category,source_type,assigned_to_user_id,created_by_user_id) VALUES ('t','o','T','TRAINING','TRAINING_ASSIGNMENT','u','u');
    INSERT INTO training_assignments (id,organization_id,course_id,employee_user_id,task_id,extra_quiz_attempts) VALUES ('a','o','c1','u','t',2);
    INSERT INTO training_quizzes (id,organization_id,course_id,version_number,status,title,passing_score,created_at,updated_at,archived_at) VALUES
      ('q1','o','c1',1,'ARCHIVED','Quiz',80,'x','x','y'),('q2','o','c1',2,'PUBLISHED','Quiz',80,'x','x',NULL),('q3','o','c3',1,'ARCHIVED','Old',80,'x','x','y');
    INSERT INTO training_quiz_attempts (id,organization_id,assignment_id,quiz_id,user_id,training_cycle,attempt_number,status,question_count,score,passing_score,passed,started_at,submitted_at) VALUES
      ('x1','o','a','q1','u',1,1,'SUBMITTED',2,50,80,0,'s','e'),('x2','o','a','q2','u',1,2,'SUBMITTED',2,100,80,1,'s','e');
    INSERT INTO employee_training_profiles (id,organization_id,user_id,job_title,equipment_tags_json,updated_by_user_id) VALUES ('p','o','u','Welder','["torch"]','u');
    INSERT INTO training_requirements (id,organization_id,course_id,facility_id,name,equipment_tags_json,created_by_user_id) VALUES ('r','o','c1','f','Rule','["torch","mask"]','u');
  `);
  applyMigrations(db, migrations.filter((m) => m.version === 32));
  const all = (sql) => db.prepare(sql).all().map((row) => Object.values(row));
  const titles = all("SELECT title FROM training_courses WHERE organization_id='o' ORDER BY id").flat();
  assert.equal(titles[0], 'Test');
  assert.equal(new Set(titles.map((t) => t.toLowerCase())).size, 3, 'a renamed duplicate never collides with an existing title');
  assert.equal(db.prepare("SELECT title FROM training_courses WHERE id='c4'").get().title, 'Test', 'other organizations are unaffected');
  assert.throws(() => db.exec("INSERT INTO training_courses (id,organization_id,title,created_by_user_id) VALUES ('c9','o',' TEST','u')"), /UNIQUE/);
  assert.deepEqual(all("SELECT id, category FROM training_courses WHERE organization_id='o' ORDER BY id"), [['c1', 'Safety'], ['c2', 'Widgets'], ['c3', 'OSHA']]);
  assert.deepEqual(all("SELECT id, sort_order FROM training_course_materials ORDER BY sort_order"), [['m1', 1], ['m2', 2]]);
  assert.deepEqual(all('SELECT id, course_quiz_id, score, passed FROM training_quiz_attempts ORDER BY id'), [['x1', 'c1', 50, 0], ['x2', 'c1', 100, 1]]);
  assert.deepEqual(all('SELECT id, course_quiz_id, version_number, status FROM training_quizzes ORDER BY id'), [['q1', 'c1', 1, 'ARCHIVED'], ['q2', 'c1', 2, 'PUBLISHED'], ['q3', 'c3', 1, 'ARCHIVED']]);
  assert.deepEqual(all('SELECT id, sort_order, retired_at IS NULL FROM training_course_quizzes ORDER BY id'), [['c1', 3, 1], ['c3', 1, 0]]);
  assert.deepEqual(all('SELECT assignment_id, extra FROM training_quiz_extra_attempts'), [['a', 2]]);
  assert.deepEqual(all("SELECT l.name FROM employee_training_profiles p JOIN training_lists l ON l.id=p.job_type_id"), [['Welder']]);
  assert.deepEqual(all("SELECT name FROM training_lists WHERE list_type='EQUIPMENT' ORDER BY name"), [['mask'], ['torch']]);
  assert.deepEqual(all('SELECT facility_ids_json, equipment_match FROM training_requirements'), [['["f"]', 'ALL']], 'existing rules keep matching exactly as before');
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '%_copy'").get().n, 0);
  db.close();
});

test('migration 0033 turns text and JSON pick lists into links without losing or loosening anything', async () => {
  const migrations = await discoverMigrations();
  const db = applyMigrations(new DatabaseSync(':memory:'), migrations.filter((m) => m.version <= 32));
  db.exec(`
    PRAGMA foreign_keys = ON;
    INSERT INTO users (id,email,name,password_hash,password_salt) VALUES ('u','u@example.com','U','h','s');
    INSERT INTO organizations (id,name,slug) VALUES ('o','Org','org'),('o2','Other','other');
    INSERT INTO facilities (id,organization_id,name) VALUES ('f','o','Plant');
    INSERT INTO training_lists (id,organization_id,list_type,name,equipment_tags_json) VALUES
      ('cat','o','CATEGORY','Safety','[]'),('cat2','o2','CATEGORY','Safety','[]'),('job','o','JOB_TYPE','Welder','["torch","not listed yet"]'),('eq','o','EQUIPMENT','Torch','[]');
    INSERT INTO training_courses (id,organization_id,title,category,delivery_type,created_by_user_id,auto_verify_quiz) VALUES
      ('c','o','Hot work','safety','ON_THE_JOB','u',1),('c2','o','By hand','Unlisted','ONLINE','u',1),('c3','o2','Elsewhere','Safety','OTHER','u',1);
    INSERT INTO training_requirements (id,organization_id,course_id,facility_id,name,due_within_days,recurrence_months,verification_required,evidence_required,job_type_ids_json,facility_ids_json,equipment_tags_json,equipment_match,active,created_by_user_id) VALUES
      ('r1','o','c','f','A',30,24,0,0,'["job","gone"]','["f"]','["TORCH"]','ALL',1,'u'),('r2','o','c',NULL,'B',10,12,1,1,'[]','[]','[]','ANY',1,'u'),('r3','o','c2',NULL,'Off',5,6,1,1,'[]','[]','[]','ANY',0,'u');
    INSERT INTO employee_training_profiles (id,organization_id,user_id,job_title,job_type_id,equipment_tags_json,notes,updated_by_user_id) VALUES ('p','o','u','Welder','job','["torch","grinder"]','keep me','u');
    INSERT INTO training_course_materials (id,organization_id,course_id,material_type,title,required,object_key,file_name,content_type,size_bytes) VALUES
      ('m1','o','c','QUIZ','Paper quiz',1,'k1','q.pdf','application/pdf',1),('m2','o','c','PROCEDURE','SOP',1,'k2','s.pdf','application/pdf',1),('m3','o','c','TRAINING_DOCUMENT','Clip',1,'k3','v.mp4','video/mp4',1),('m4','o','c','INSTRUCTOR_GUIDE','Guide',1,'k4','g.pdf','application/pdf',1);
    INSERT INTO tasks (id,organization_id,title,category,source_type,assigned_to_user_id,created_by_user_id) VALUES ('t1','o','T','TRAINING','TRAINING_ASSIGNMENT','u','u'),('t2','o','T','TRAINING','TRAINING_ASSIGNMENT','u','u');
    INSERT INTO training_assignments (id,organization_id,course_id,requirement_id,employee_user_id,task_id,status,acknowledgment_text,completed_at) VALUES ('a1','o','c','r1','u','t1','VERIFIED','I did it','2026-01-01T00:00:00.000Z'),('a2','o','c2',NULL,'u','t2','ASSIGNED','',NULL);
  `);
  applyMigrations(db, migrations.filter((m) => m.version === 33));
  const all = (sql) => db.prepare(sql).all().map((row) => Object.values(row));
  assert.deepEqual(all('SELECT c.id, k.name FROM training_courses c JOIN training_categories k ON k.id=c.category_id ORDER BY c.id'), [['c', 'Safety'], ['c2', 'Unlisted'], ['c3', 'Safety']]);
  assert.equal(db.prepare("SELECT category_id FROM training_courses WHERE id='c3'").get().category_id, 'cat2', 'a category links within its own organization');
  assert.deepEqual(all('SELECT id, delivery_type_code, assign_mode, due_within_days, recurrence_months, evidence_required, auto_verify_quiz FROM training_courses ORDER BY id'),
    [['c', 'ON_THE_JOB', 'AUTO', 10, 12, 1, 0], ['c2', 'ONLINE', 'MANUAL', 30, null, 0, 1], ['c3', 'OTHER', 'MANUAL', 30, null, 0, 1]], 'stricter settings win, and nothing becomes automatic that was not');
  assert.deepEqual(all('SELECT * FROM training_requirement_job_types'), [['r1', 'job']]);
  assert.deepEqual(all('SELECT * FROM training_requirement_facilities'), [['r1', 'f']]);
  assert.deepEqual(all('SELECT x.requirement_id, e.name FROM training_requirement_equipment x JOIN training_equipment e ON e.id=x.equipment_id'), [['r1', 'Torch']]);
  assert.deepEqual(all('SELECT e.name FROM training_job_type_equipment x JOIN training_equipment e ON e.id=x.equipment_id ORDER BY 1'), [['not listed yet'], ['Torch']]);
  assert.deepEqual(all('SELECT e.name FROM training_profile_equipment x JOIN training_equipment e ON e.id=x.equipment_id ORDER BY 1'), [['grinder'], ['Torch']]);
  assert.deepEqual({ ...db.prepare('SELECT job_type_id, notes, no_login FROM employee_training_profiles').get() }, { job_type_id: 'job', notes: 'keep me', no_login: 0 });
  assert.deepEqual(all('SELECT id, material_type_code, required FROM training_course_materials ORDER BY id'), [['m1', 'OTHER', 0], ['m2', 'PROCEDURE', 1], ['m3', 'TRAINING_VIDEO', 1], ['m4', 'INSTRUCTOR_GUIDE', 0]]);
  assert.deepEqual(all('SELECT id, source, requirement_id, acknowledged_at FROM training_assignments ORDER BY id'), [['a1', 'AUTOMATIC', 'r1', '2026-01-01T00:00:00.000Z'], ['a2', 'MANUAL', null, null]]);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  for (const sql of ["UPDATE training_courses SET category_id='nope' WHERE id='c'", "UPDATE training_courses SET delivery_type_code='MADE_UP' WHERE id='c'", "UPDATE training_course_materials SET material_type_code='QUIZ' WHERE id='m1'", "DELETE FROM training_job_types WHERE id='job'", "DELETE FROM training_equipment WHERE id='eq'"]) {
    assert.throws(() => db.exec(sql), /FOREIGN KEY/, sql);
  }
  db.exec("DELETE FROM organizations WHERE id='o2'");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM training_categories WHERE organization_id='o2'").get().n, 0, 'deleting an organization still cleans up its lists');
  db.close();
});

test('migration 0034 numbers everyone, splits names, and keeps one open invitation per address', async () => {
  const migrations = await discoverMigrations();
  const db = applyMigrations(new DatabaseSync(':memory:'), migrations.filter((m) => m.version <= 33));
  db.exec(`
    PRAGMA foreign_keys = ON;
    INSERT INTO users (id,email,name,password_hash,password_salt) VALUES ('u1','a@x.com','Dana Trainer','h','s'),('u2','b@x.com','Maria Elena de la Cruz','h','s'),('u3','c@x.com','Cher','h','s'),('u4','d@x.com','  Left Earlier ','h','s');
    INSERT INTO organizations (id,name,slug) VALUES ('o','Org','org'),('o2','Other','other');
    INSERT INTO memberships (id,user_id,organization_id,role,status) VALUES ('m1','u1','o','OWNER','ACTIVE'),('m2','u2','o','EMPLOYEE','ACTIVE'),('m3','u3','o','EMPLOYEE','ACTIVE'),('m4','u4','o','EMPLOYEE','SUSPENDED'),('m5','u1','o2','OWNER','ACTIVE');
    INSERT INTO employee_training_profiles (id,organization_id,user_id,notes) VALUES ('p2','o','u2','keep');
    INSERT INTO invitations (id,organization_id,email,role,facility_scope,token_hash,expires_at,created_by,created_at,accepted_at) VALUES
      ('i1','o','new@x.com','EMPLOYEE','ALL','t1',1,'u1','2026-01-01',NULL),('i2','o','NEW@x.com','EMPLOYEE','ALL','t2',1,'u1','2026-01-03',NULL),('i3','o','new@x.com','EMPLOYEE','ALL','t3',1,'u1','2026-01-02',NULL),
      ('i4','o2','new@x.com','EMPLOYEE','ALL','t4',1,'u1','2026-01-01',NULL),('i5','o','b@x.com','EMPLOYEE','ALL','t5',1,'u1','2026-01-01','2026-01-02');
  `);
  applyMigrations(db, migrations.filter((m) => m.version === 34));
  const all = (sql) => db.prepare(sql).all().map((row) => Object.values(row));
  assert.deepEqual(all("SELECT user_id, first_name, middle_name, last_name, notes FROM employee_training_profiles WHERE organization_id='o' ORDER BY user_id"), [
    ['u1', 'Dana', '', 'Trainer', ''], ['u2', 'Maria', 'Elena de la', 'Cruz', 'keep'], ['u3', 'Cher', '', '', ''], ['u4', 'Left', '', 'Earlier', '']]);
  assert.deepEqual(all("SELECT organization_id, group_concat(employee_number) FROM (SELECT * FROM employee_training_profiles ORDER BY organization_id, employee_number) GROUP BY organization_id"), [['o', '1,2,3,4'], ['o2', '1']]);
  assert.deepEqual(all('SELECT id, cancelled_at IS NULL FROM invitations ORDER BY id'), [['i1', 0], ['i2', 1], ['i3', 0], ['i4', 1], ['i5', 1]], 'only the newest open invitation is kept');
  assert.throws(() => db.exec("INSERT INTO invitations (id,organization_id,email,role,facility_scope,token_hash,expires_at,created_by) VALUES ('i6','o','new@X.com','EMPLOYEE','ALL','t6',1,'u1')"), /UNIQUE/);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  db.close();
});

test('migration 0035 turns departments into a list and gives every open invitation an employee record', async () => {
  const migrations = await discoverMigrations();
  const db = applyMigrations(new DatabaseSync(':memory:'), migrations.filter((m) => m.version <= 34));
  db.exec(`
    PRAGMA foreign_keys = ON;
    INSERT INTO users (id,email,name,password_hash,password_salt) VALUES ('u1','a@x.com','Dana Trainer','h','s'),('u2','b@x.com','Sam Operator','h','s'),('u3','c@x.com','Lee Hand','h','s');
    INSERT INTO organizations (id,name,slug) VALUES ('o','Org','org'),('o2','Other','other');
    INSERT INTO employee_training_profiles (id,organization_id,user_id,department,employee_number,hr_employee_id,notes) VALUES ('p1','o','u1','Paint',1,'HR-1','keep'),('p2','o','u2',' paint ',2,'6f9619ff-8b86-d011-b42d-00c04fc964ff',''),('p3','o','u3','',3,NULL,''),('p4','o2','u3','Paint',1,NULL,'');
    INSERT INTO invitations (id,organization_id,email,role,facility_scope,token_hash,expires_at,created_by,accepted_at,cancelled_at,person_user_id) VALUES
      ('i1','o','new@x.com','EMPLOYEE','ALL','t1',1,'u1',NULL,NULL,NULL),('i2','o','old@x.com','EMPLOYEE','ALL','t2',1,'u1','2026-01-01',NULL,NULL),('i3','o','b2@x.com','EMPLOYEE','ALL','t3',1,'u1',NULL,NULL,'u2');
  `);
  applyMigrations(db, migrations.filter((m) => m.version === 35));
  const all = (sql) => db.prepare(sql).all().map((row) => Object.values(row));
  assert.deepEqual(all("SELECT p.id, d.organization_id, d.name, p.notes FROM employee_training_profiles p JOIN departments d ON d.id=p.department_id ORDER BY p.id"), [['p1', 'o', 'Paint', 'keep'], ['p2', 'o', 'Paint', ''], ['p4', 'o2', 'Paint', '']]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM departments').get().n, 2, 'one entry however it was typed');
  assert.deepEqual(all("SELECT hr_employee_id FROM employee_training_profiles WHERE id IN ('p1','p2') ORDER BY id"), [['HR-1'], [null]]);
  assert.deepEqual(all("SELECT i.id, p.employee_number, p.work_email, p.no_login FROM invitations i JOIN employee_training_profiles p ON p.user_id=i.person_user_id WHERE i.person_user_id LIKE 'invited-%'"), [['i1', 4, 'new@x.com', 1]]);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.throws(() => db.exec("DELETE FROM departments WHERE organization_id='o'"), /FOREIGN KEY/);
  db.close();
});

test('migration 0037 makes "everyone" explicit, tells waivers apart, and knows which IDs HR vouches for', async () => {
  const migrations = await discoverMigrations();
  const db = applyMigrations(new DatabaseSync(':memory:'), migrations.filter((m) => m.version <= 36));
  db.exec(`PRAGMA foreign_keys = ON;
    INSERT INTO users (id,email,name,password_hash,password_salt) VALUES ('u','a@x.com','Dana Trainer','h','s'),('u2','b@x.com','Sam Operator','h','s');
    INSERT INTO organizations (id,name,slug) VALUES ('o','Org','org');
    INSERT INTO training_categories (id,organization_id,name) VALUES ('k','o','Safety');
    INSERT INTO training_job_types (id,organization_id,name) VALUES ('j','o','Welder');
    INSERT INTO training_courses (id,organization_id,title,category_id,delivery_type_code,created_by_user_id,assign_mode,active) VALUES
      ('all','o','Orientation','k','ONLINE','u','AUTO',1),('some','o','Welding','k','ONLINE','u','AUTO',1),('open','o','Open group','k','ONLINE','u','AUTO',1),('draft','o','Draft','k','ONLINE','u','AUTO',0),('hand','o','By hand','k','ONLINE','u','MANUAL',1),('role','o','By role','k','ONLINE','u','AUTO',1);
    INSERT INTO training_requirements (id,organization_id,course_id,name,required_roles_json,active,created_by_user_id) VALUES ('r1','o','some','x','[]',1,'u'),('r2','o','open','x','[]',1,'u'),('r3','o','role','x','["EMPLOYEE"]',1,'u'),('r4','o','all','x','[]',0,'u');
    INSERT INTO training_requirement_job_types (requirement_id,job_type_id) VALUES ('r1','j');
    INSERT INTO tasks (id,organization_id,title,category,source_type,assigned_to_user_id,created_by_user_id) VALUES ('t1','o','T','TRAINING','TRAINING_ASSIGNMENT','u','u'),('t2','o','T','TRAINING','TRAINING_ASSIGNMENT','u','u'),('t3','o','T','TRAINING','TRAINING_ASSIGNMENT','u','u');
    INSERT INTO training_assignments (id,organization_id,course_id,employee_user_id,task_id,status,waiver_reason) VALUES ('a1','o','all','u','t1','WAIVED','No longer on the employee list.'),('a2','o','all','u','t2','WAIVED','Certified trainer.'),('a3','o','all','u2','t3','ASSIGNED','');
    INSERT INTO employee_training_profiles (id,organization_id,user_id,employee_number,hr_employee_id) VALUES ('p1','o','u',1,'1042'),('p2','o','u2',2,'77');
    INSERT INTO integration_connections (id,organization_id,connection_type,name,created_by_user_id) VALUES ('c','o','DIRECTORY','HR','u');
    INSERT INTO directory_sync_runs (id,organization_id,source_connection_id,initiated_by_user_id,mode) VALUES ('run','o','c','u','APPLY');
    INSERT INTO external_directory_people (id,organization_id,source_connection_id,external_id,email,display_name,matched_user_id,last_sync_run_id,employee_id) VALUES ('x1','o','c','1042','','Dana Trainer','u','run','1042'),('x2','o','c','88','','Sam Operator','u2','run','88');`);
  applyMigrations(db, migrations.filter((m) => m.version === 37));
  const all = (sql) => db.prepare(sql).all().map((row) => Object.values(row));
  assert.deepEqual(all('SELECT id, assign_mode, assign_everyone FROM training_courses ORDER BY id'), [['all', 'AUTO', 1], ['draft', 'AUTO', 0], ['hand', 'MANUAL', 0], ['open', 'AUTO', 1], ['role', 'AUTO', 0], ['some', 'AUTO', 0]]);
  assert.deepEqual(all('SELECT id FROM training_requirements WHERE active=1 ORDER BY id'), [['r1'], ['r3']]);
  assert.deepEqual(all('SELECT id, withdrawn_at IS NOT NULL FROM training_assignments ORDER BY id'), [['a1', 1], ['a2', 0], ['a3', 0]]);
  assert.deepEqual(all('SELECT id, hr_id_confirmed_by FROM employee_training_profiles ORDER BY id'), [['p1', 'c'], ['p2', null]], 'an ID the source does not know is only what somebody typed');
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.throws(() => db.exec("INSERT INTO employee_former_identities (id,organization_id,user_id,first_name) VALUES ('f','o','u','Only')"), /CHECK/);
  db.close();
});

test('migration 0038 tells drafts from training that was switched off, and keeps one review per entry', async () => {
  const migrations = await discoverMigrations();
  const db = applyMigrations(new DatabaseSync(':memory:'), migrations.filter((m) => m.version <= 37));
  db.exec(`PRAGMA foreign_keys = ON;
    INSERT INTO users (id,email,name,password_hash,password_salt) VALUES ('u','a@x.com','Dana Trainer','h','s');
    INSERT INTO organizations (id,name,slug) VALUES ('o','Org','org');
    INSERT INTO training_categories (id,organization_id,name) VALUES ('k','o','Safety');
    INSERT INTO training_courses (id,organization_id,title,category_id,delivery_type_code,created_by_user_id,active) VALUES ('on','o','On','k','ONLINE','u',1),('new','o','New','k','ONLINE','u',0),('off','o','Off','k','ONLINE','u',0);
    INSERT INTO tasks (id,organization_id,title,category,source_type,assigned_to_user_id,created_by_user_id) VALUES ('t1','o','T','TRAINING','TRAINING_ASSIGNMENT','u','u');
    INSERT INTO training_assignments (id,organization_id,course_id,employee_user_id,task_id) VALUES ('a1','o','off','u','t1');
    INSERT INTO integration_connections (id,organization_id,connection_type,name,created_by_user_id) VALUES ('c','o','DIRECTORY','HR','u');`);
  applyMigrations(db, migrations.filter((m) => m.version === 38));
  assert.deepEqual(db.prepare('SELECT id, activated_at IS NULL AS draft FROM training_courses ORDER BY id').all().map((r) => [r.id, r.draft]), [['new', 1], ['off', 0], ['on', 0]]);
  db.exec("INSERT INTO employee_review_items (id,organization_id,connection_id,row_key) VALUES ('i','o','c','id:1|ana')");
  assert.throws(() => db.exec("INSERT INTO employee_review_items (id,organization_id,connection_id,row_key) VALUES ('i2','o','c','id:1|ana')"), /UNIQUE/);
  assert.throws(() => db.exec("INSERT INTO import_column_mappings (organization_id,import_type,heading) VALUES ('o','NOPE','x')"), /CHECK/);
  db.exec("DELETE FROM integration_connections WHERE id='c'");
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM employee_review_items').get().n, 0);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  db.close();
});

test('migration 0039 keeps earlier imports as history and leaves existing choices as they were', async () => {
  const migrations = await discoverMigrations();
  const db = applyMigrations(new DatabaseSync(':memory:'), migrations.filter((m) => m.version <= 38));
  db.exec(`PRAGMA foreign_keys = ON;
    INSERT INTO users (id,email,name,password_hash,password_salt) VALUES ('u','a@x.com','Dana Trainer','h','s');
    INSERT INTO organizations (id,name,slug) VALUES ('o','Org','org');
    INSERT INTO integration_connections (id,organization_id,connection_type,name,created_by_user_id) VALUES ('c','o','DIRECTORY','HR','u'),('f','o','EMPLOYEE_UPLOAD','Uploaded files','u');
    INSERT INTO directory_sync_runs (id,organization_id,source_connection_id,initiated_by_user_id,mode,summary_json) VALUES ('r1','o','c','u','APPLY','{"added":2}'),('r2','o','f','u','APPLY','{"added":1}'),('r3','o','c','u','APPLY','{"settling":true}');
    INSERT INTO employee_review_items (id,organization_id,connection_id,row_key,status) VALUES ('i','o','c','id:1|ana','IGNORED');`);
  applyMigrations(db, migrations.filter((m) => m.version === 39));
  const all = (sql) => db.prepare(sql).all().map((row) => Object.values(row));
  assert.deepEqual(all('SELECT id, kind, started_by, source_name, initiated_by_name, status, change_count FROM directory_sync_runs ORDER BY id'), [['r1', 'EMPLOYEE', '', 'HR', 'Dana Trainer', 'DONE', null], ['r2', 'EMPLOYEE', 'UPLOAD', 'Uploaded file', 'Dana Trainer', 'DONE', null], ['r3', 'EMPLOYEE', 'REVIEW', 'HR', 'Dana Trainer', 'DONE', null]]);
  assert.deepEqual(all('SELECT leave_out, leave_out_until FROM employee_review_items'), [['ALWAYS', null]], 'what was left out stays out until somebody changes it');
  db.exec("INSERT INTO directory_sync_changes (id,run_id,position,entity,entity_id,name,change) VALUES ('x','r1',0,'EMPLOYEE','u','Dana','CHANGED'); DELETE FROM integration_connections WHERE id='c'");
  assert.deepEqual(all("SELECT source_connection_id, source_name FROM directory_sync_runs WHERE id='r1'"), [[null, 'HR']], 'the history outlives the source');
  db.exec("DELETE FROM organizations WHERE id='o'");
  assert.deepEqual([all('SELECT COUNT(*) FROM directory_sync_changes'), db.prepare('PRAGMA foreign_key_check').all()], [[[0]], []]);
  db.close();
});

test('migration 0040 leaves roles somebody chose alone, and the rules decide about the rest', async () => {
  const migrations = await discoverMigrations();
  const db = applyMigrations(new DatabaseSync(':memory:'), migrations.filter((m) => m.version <= 39));
  db.exec(`PRAGMA foreign_keys = ON;
    INSERT INTO users (id,email,name,password_hash,password_salt) VALUES ('u','a@x.com','Boss','h','s'),('v','b@x.com','Worker','h','s'),('w','c@x.com','Invited','h','s');
    INSERT INTO organizations (id,name,slug) VALUES ('o','Org','org');
    INSERT INTO memberships (id,user_id,organization_id,role) VALUES ('m1','u','o','ADMIN'),('m2','v','o','EMPLOYEE');
    INSERT INTO employee_training_profiles (id,organization_id,user_id,employee_number) VALUES ('p1','o','u',1),('p2','o','v',2),('p3','o','w',3);
    INSERT INTO invitations (id,organization_id,email,role,token_hash,expires_at,created_by,person_user_id) VALUES ('i','o','c@x.com','SUPERVISOR','t',1,'u','w');
    INSERT INTO departments (id,organization_id,name) VALUES ('d','o','Safety');`);
  applyMigrations(db, migrations.filter((m) => m.version === 40 || m.version === 41));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='organization_words'").get().n, 0);
  assert.deepEqual(db.prepare('SELECT id, role_by, app_role FROM employee_training_profiles ORDER BY id').all().map((r) => Object.values(r)), [['p1', 'PERSON', null], ['p2', '', null], ['p3', 'PERSON', null]]);
  assert.throws(() => db.exec("INSERT INTO role_rules (id,organization_id,position,role) VALUES ('r','o',0,'OWNER')"), /CHECK/);
  db.exec("INSERT INTO role_rules (id,organization_id,position,role) VALUES ('r','o',0,'SUPERVISOR'); INSERT INTO role_rule_departments VALUES ('r','d')");
  assert.throws(() => db.exec("DELETE FROM departments WHERE id='d'"), /FOREIGN KEY/);
  db.exec("DELETE FROM organizations WHERE id='o'");
  assert.deepEqual([db.prepare('SELECT COUNT(*) AS n FROM role_rule_departments').get().n, db.prepare('PRAGMA foreign_key_check').all()], [0, []]);
  db.close();
});

test('migration 0036 keeps the equipment of every job type', async () => {
  const migrations = await discoverMigrations();
  const db = applyMigrations(new DatabaseSync(':memory:'), migrations.filter((m) => m.version <= 35));
  db.exec(`PRAGMA foreign_keys = ON;
    INSERT INTO organizations (id,name,slug) VALUES ('o','Org','org');
    INSERT INTO departments (id,organization_id,name) VALUES ('d','o','Manufacturing');
    INSERT INTO training_job_types (id,organization_id,name) VALUES ('j','o','Press operator');
    INSERT INTO training_equipment (id,organization_id,name) VALUES ('e1','o','Press'),('e2','o','Forklift');
    INSERT INTO training_job_type_equipment (job_type_id,equipment_id) VALUES ('j','e1'),('j','e2');`);
  applyMigrations(db, migrations.filter((m) => m.version === 36));
  const all = (sql) => db.prepare(sql).all().map((row) => Object.values(row));
  assert.deepEqual(all('SELECT equipment_id, department_id, job_type_id FROM training_equipment_users ORDER BY 1'), [['e1', null, 'j'], ['e2', null, 'j']]);
  assert.throws(() => db.exec("INSERT INTO training_equipment_users (id,equipment_id,job_type_id) VALUES ('x','e1','j')"), /UNIQUE/);
  assert.throws(() => db.exec("INSERT INTO training_equipment_users (id,equipment_id) VALUES ('x','e1')"), /CHECK/);
  db.exec("INSERT INTO training_equipment_users (id,equipment_id,department_id,job_type_id) VALUES ('x','e1','d','j')");
  assert.throws(() => db.exec("DELETE FROM departments WHERE id='d'"), /FOREIGN KEY/);
  db.exec("DELETE FROM organizations WHERE id='o'");
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM training_equipment_users').get().n, 0);
  db.close();
});
