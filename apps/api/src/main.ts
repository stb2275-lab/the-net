import { startQueue } from './jobs/boss.js';
import { loadConfig } from './config.js';
import { Db } from './db.js';
import { buildApp } from './app.js';

const cfg = loadConfig();
const db = Db.connect(cfg.DATABASE_URL, cfg.DATABASE_URL_OWNER);
const boss = await startQueue(cfg.DATABASE_URL_OWNER);
const app = await buildApp(cfg, db, boss);
await app.listen({ port: cfg.PORT, host: '0.0.0.0' });
for (const sig of ['SIGTERM', 'SIGINT'] as const) process.on(sig, async () => { await app.close(); await db.close(); process.exit(0); });
