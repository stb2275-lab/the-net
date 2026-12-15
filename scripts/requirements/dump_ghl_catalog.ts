// Writes the GoHighLevel parity catalog used by the workflow engine to JSON, so the requirements matrix lists the same rows.
import { writeFileSync } from 'node:fs';
import { ACTIONS, TRIGGERS } from '../../apps/api/src/lib/workflows/catalog.js';
writeFileSync(new URL('./ghl_catalog.json', import.meta.url), JSON.stringify({ triggers: TRIGGERS, actions: ACTIONS }, null, 1) + '\n');
