import { migrateUp, migrateDown, loadMigrations } from './migrate.js';
import pg from 'pg';
const url = process.env.DATABASE_URL_OWNER;
if (!url) { console.error('DATABASE_URL_OWNER is not set'); process.exit(1); }
const cmd = process.argv[2] ?? 'up';
if (cmd === 'up') { await migrateUp(url); }
else if (cmd === 'down') { await migrateDown(url); }
else if (cmd === 'status') {
  const c = new pg.Client({ connectionString: url }); await c.connect();
  const done = new Set((await c.query('select id from schema_migrations').catch(() => ({ rows: [] as { id: string }[] }))).rows.map(r => r.id));
  for (const m of loadMigrations()) console.log(`${done.has(m.id) ? 'applied' : 'pending'}  ${m.id}`);
  await c.end();
} else { console.error('usage: up | down | status'); process.exit(1); }
