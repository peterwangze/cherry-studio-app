import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import { type MigrationSqliteClient, applyDatabaseMigrations } from '../migrationRunner';
import { migrations } from '../migrations';

// v0.5.3-preset-messages.1 shipped this table as its own `0013_boring_stingray` migration. Its
// timestamp sits between upstream's 0013 and 0014, so the timestamp-ordered runner treats upstream's
// 0013 as applied and skips it when such a database upgrades. The retired migration is emulated
// here exactly as that release recorded it.
const FIRST_FORK_RELEASE = {
  presetMessageSql: `CREATE TABLE \`preset_message\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`title\` text NOT NULL,
	\`content\` text NOT NULL,
	\`created_at\` integer NOT NULL,
	\`updated_at\` integer NOT NULL
);
`,
  when: 1793924374804,
};
const SKIPPED_UPSTREAM_INDEX = 'agent_session_forked_from_created_id_idx';

function createAsyncAdapter(raw: DatabaseSync): MigrationSqliteClient {
  return {
    execAsync: async (sql: string) => {
      raw.exec(sql);
    },
    runAsync: async (sql: string, ...params: unknown[]) => {
      const bound = (
        params.length === 1 && Array.isArray(params[0]) ? params[0] : params
      ) as SQLInputValue[];
      const result = raw.prepare(sql).run(...bound);
      return { changes: Number(result.changes), lastInsertRowId: Number(result.lastInsertRowid) };
    },
    getAllAsync: async <T>(sql: string, ...params: unknown[]) => {
      const bound = (
        params.length === 1 && Array.isArray(params[0]) ? params[0] : params
      ) as SQLInputValue[];
      return raw.prepare(sql).all(...bound) as T[];
    },
    getFirstAsync: async <T>(sql: string, ...params: unknown[]) => {
      const bound = (
        params.length === 1 && Array.isArray(params[0]) ? params[0] : params
      ) as SQLInputValue[];
      return (raw.prepare(sql).get(...bound) as T | undefined) ?? null;
    },
  } as unknown as MigrationSqliteClient;
}

/** A populated database as the first fork release left it: upstream 0000–0012, then its own 0013. */
async function createFirstForkReleaseDatabase() {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON');
  await applyDatabaseMigrations(createAsyncAdapter(raw), migrations, { targetCount: 13 });
  raw.exec(FIRST_FORK_RELEASE.presetMessageSql);
  raw
    .prepare('INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)')
    .run('', FIRST_FORK_RELEASE.when);
  raw.exec(`
    INSERT INTO preset_message (id, title, content, created_at, updated_at)
    VALUES ('pm-1', 'Greeting', 'Hello', 1, 1);
    INSERT INTO agent (id, name, order_key, created_at, updated_at)
    VALUES ('agent', 'Agent', 'a0', 1, 1);
    INSERT INTO agent_session (id, agent_id, name, last_activity_at, created_at, updated_at)
    VALUES ('session-1', 'agent', 'Before 0.7.0', 10, 1, 1);
    INSERT INTO agent_session_message
      (id, session_id, parent_id, turn_id, siblings_group_id, role, data, status, created_at, updated_at)
    VALUES ('message-1', 'session-1', NULL, NULL, 0, 'user',
      '{"parts":[{"type":"text","text":"Kept across the upgrade"}]}', 'success', 2, 2);
  `);
  return raw;
}

function indexColumns(raw: DatabaseSync, name: string) {
  return (raw.prepare(`PRAGMA index_info('${name}')`).all() as { name: string }[]).map(
    ({ name: column }) => column,
  );
}

function tableExists(raw: DatabaseSync, name: string) {
  return Boolean(
    raw.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name),
  );
}

function appliedCount(raw: DatabaseSync) {
  return (
    raw.prepare('SELECT count(*) AS count FROM __drizzle_migrations').get() as { count: number }
  ).count;
}

describe('preset message migration', () => {
  test('a fresh database ends with every upstream table, the preset table and both indexes', async () => {
    const raw = new DatabaseSync(':memory:');
    try {
      raw.exec('PRAGMA foreign_keys = ON');
      await applyDatabaseMigrations(createAsyncAdapter(raw), migrations);
      const latest = migrations.journal.entries.at(-1)!;
      expect(appliedCount(raw)).toBe(migrations.journal.entries.length);
      expect(
        raw.prepare('SELECT max(created_at) AS latest FROM __drizzle_migrations').get(),
      ).toEqual({ latest: latest.when });
      expect(tableExists(raw, 'preset_message')).toBe(true);
      expect(indexColumns(raw, SKIPPED_UPSTREAM_INDEX)).toEqual([
        'forked_from_session_id',
        'created_at',
        'id',
      ]);
      expect(raw.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    } finally {
      raw.close();
    }
  });

  test('an upstream 0.7.0 database gains the preset table without touching its data', async () => {
    const raw = new DatabaseSync(':memory:');
    try {
      raw.exec('PRAGMA foreign_keys = ON');
      await applyDatabaseMigrations(createAsyncAdapter(raw), migrations, {
        targetCount: migrations.journal.entries.length - 1,
      });
      expect(indexColumns(raw, SKIPPED_UPSTREAM_INDEX)).toHaveLength(3);
      expect(tableExists(raw, 'preset_message')).toBe(false);
      raw.exec(`
        INSERT INTO agent (id, name, order_key, created_at, updated_at) VALUES ('agent', 'Agent', 'a0', 1, 1);
        INSERT INTO agent_session (id, agent_id, name, last_activity_at, created_at, updated_at)
        VALUES ('session-1', 'agent', 'Kept', 10, 1, 1);
      `);
      await applyDatabaseMigrations(createAsyncAdapter(raw), migrations);
      expect(appliedCount(raw)).toBe(migrations.journal.entries.length);
      expect(raw.prepare('SELECT name FROM agent_session').all()).toEqual([{ name: 'Kept' }]);
      expect(tableExists(raw, 'preset_message')).toBe(true);
      expect(indexColumns(raw, SKIPPED_UPSTREAM_INDEX)).toEqual([
        'forked_from_session_id',
        'created_at',
        'id',
      ]);
      expect(raw.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    } finally {
      raw.close();
    }
  });

  test('a database from the first fork release upgrades without losing presets or the skipped index', async () => {
    const raw = await createFirstForkReleaseDatabase();
    try {
      expect(indexColumns(raw, SKIPPED_UPSTREAM_INDEX)).toEqual([]);
      await applyDatabaseMigrations(createAsyncAdapter(raw), migrations);
      const latest = migrations.journal.entries.at(-1)!;

      // Upstream 0013 (skipped by timestamp) and a later one (0016) are both present.
      expect(indexColumns(raw, SKIPPED_UPSTREAM_INDEX)).toEqual([
        'forked_from_session_id',
        'created_at',
        'id',
      ]);
      expect(
        (raw.prepare('PRAGMA table_info(agent_session)').all() as { name: string }[]).map(
          ({ name }) => name,
        ),
      ).toContain('model');
      expect(raw.prepare('SELECT id, title, content FROM preset_message').all()).toEqual([
        { id: 'pm-1', title: 'Greeting', content: 'Hello' },
      ]);
      expect(raw.prepare('SELECT name FROM agent_session').all()).toEqual([
        { name: 'Before 0.7.0' },
      ]);
      expect(appliedCount(raw)).toBe(migrations.journal.entries.length);
      // The retired row stays in place of the skipped migration, which stays unrecorded.
      const applied = (
        raw.prepare('SELECT created_at FROM __drizzle_migrations ORDER BY created_at').all() as {
          created_at: number;
        }[]
      ).map(({ created_at }) => Number(created_at));
      const skipped = migrations.journal.entries.find(
        ({ tag }) => tag === '0013_agent_session_branches',
      )!;
      expect(applied).toContain(FIRST_FORK_RELEASE.when);
      expect(applied).not.toContain(skipped.when);
      expect(skipped.when).toBeLessThan(FIRST_FORK_RELEASE.when);
      expect(applied.at(-1)).toBe(latest.when);
      expect(raw.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
      expect(raw.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

      // A settled database is left alone.
      await applyDatabaseMigrations(createAsyncAdapter(raw), migrations);
      expect(appliedCount(raw)).toBe(migrations.journal.entries.length);
    } finally {
      raw.close();
    }
  });
});
