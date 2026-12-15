// Writes the OpenAPI document to docs/api/openapi.json from the live route schemas.
import { writeFileSync, mkdirSync } from 'node:fs';
import { Db } from './db.js';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { RecordingQueue } from './jobs/queue.js';
const cfg = loadConfig({ ...process.env, DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://unused', DATABASE_URL_OWNER: process.env.DATABASE_URL_OWNER ?? 'postgres://unused',
  PUBLIC_WEB_URL: process.env.PUBLIC_WEB_URL ?? 'https://thenet.example', API_PUBLIC_URL: process.env.API_PUBLIC_URL ?? 'https://api.thenet.example', FIELD_ENCRYPTION_KEY: '0'.repeat(64), NODE_ENV: 'test' });
const db = Db.connect(cfg.DATABASE_URL, cfg.DATABASE_URL_OWNER, 1);
const app = await buildApp(cfg, db, new RecordingQueue());
await app.ready();
mkdirSync(new URL('../../../docs/api/', import.meta.url), { recursive: true });
writeFileSync(new URL('../../../docs/api/openapi.json', import.meta.url), JSON.stringify(app.swagger(), null, 2));
await app.close(); await db.close();
console.log('wrote docs/api/openapi.json');
