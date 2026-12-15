import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
// Rebuilds the test database from the migrations before each run, so every test sees the real schema and row level security.
export default function setup() {
  const script = fileURLToPath(new URL('../../../scripts/reset-dev-db.sh', import.meta.url));
  execFileSync(script, ['thenet_test'], { stdio: 'inherit', env: { ...process.env, ADMIN_DATABASE_URL: process.env.ADMIN_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/postgres' } });
}
