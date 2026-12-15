import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

export const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

export interface Migration { id: string; up: string; down: string; checksum: string }

export function loadMigrations(dir = MIGRATIONS_DIR): Migration[] {
  const files = readdirSync(dir).filter(f => f.endsWith('.up.sql')).sort();
  return files.map(f => {
    const id = f.replace(/\.up\.sql$/, '');
    const up = readFileSync(join(dir, f), 'utf8');
    let down = '';
    try { down = readFileSync(join(dir, id + '.down.sql'), 'utf8'); } catch { /* down is optional only for data-preserving migrations */ }
    return { id, up, down, checksum: createHash('sha256').update(up).digest('hex') };
  });
}

async function ensureTable(c: pg.ClientBase) {
  await c.query(`create table if not exists schema_migrations (
    id text primary key, checksum text not null, applied_at timestamptz not null default now())`);
}

/** Applies pending migrations, each inside its own transaction, under an advisory lock so two deploys cannot race. */
export async function migrateUp(url: string, log: (m: string) => void = console.log): Promise<string[]> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const applied: string[] = [];
  try {
    await c.query('select pg_advisory_lock(727274)');
    await ensureTable(c);
    const done = new Map((await c.query('select id, checksum from schema_migrations')).rows.map(r => [r.id, r.checksum]));
    for (const m of loadMigrations()) {
      const prev = done.get(m.id);
      if (prev) {
        if (prev !== m.checksum) throw new Error(`Migration ${m.id} was edited after it was applied. Create a new migration instead.`);
        continue;
      }
      await c.query('begin');
      try {
        await c.query(m.up);
        await c.query('insert into schema_migrations(id, checksum) values ($1,$2)', [m.id, m.checksum]);
        await c.query('commit');
        applied.push(m.id);
        log(`applied ${m.id}`);
      } catch (e) {
        await c.query('rollback');
        throw new Error(`Migration ${m.id} failed and was rolled back: ${(e as Error).message}`);
      }
    }
  } finally {
    await c.query('select pg_advisory_unlock(727274)').catch(() => {});
    await c.end();
  }
  return applied;
}

/** Rolls back the most recent migration only. Down files never drop tables holding member records unless the file says so explicitly. */
export async function migrateDown(url: string, log: (m: string) => void = console.log): Promise<string | null> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query('select pg_advisory_lock(727274)');
    await ensureTable(c);
    const last = (await c.query('select id from schema_migrations order by id desc limit 1')).rows[0]?.id as string | undefined;
    if (!last) return null;
    const m = loadMigrations().find(x => x.id === last);
    if (!m || !m.down) throw new Error(`No down migration for ${last}`);
    await c.query('begin');
    try {
      await c.query(m.down);
      await c.query('delete from schema_migrations where id=$1', [last]);
      await c.query('commit');
    } catch (e) { await c.query('rollback'); throw e; }
    log(`rolled back ${last}`);
    return last;
  } finally {
    await c.query('select pg_advisory_unlock(727274)').catch(() => {});
    await c.end();
  }
}
