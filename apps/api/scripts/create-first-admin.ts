// Creates the founding network (THE NET) if it does not exist yet, makes the account its owner, and grants the platform super administrator role to an existing account that already has multifactor authentication turned on.
// Run once per environment from a trusted shell:  DATABASE_URL_OWNER=... pnpm --filter @thenet/api exec tsx scripts/create-first-admin.ts person@example.com
import pg from 'pg';
const email = process.argv[2];
const url = process.env.DATABASE_URL_OWNER;
if (!email || !url) { console.error('usage: DATABASE_URL_OWNER=... tsx scripts/create-first-admin.ts <email>'); process.exit(1); }
const c = new pg.Client({ connectionString: url }); await c.connect();
const u = (await c.query('select u.id, m.enabled_at from users u left join user_mfa m on m.user_id = u.id where u.email = $1', [email])).rows[0];
if (!u) { console.error('No account with that email. Register first.'); process.exit(1); }
if (!u.enabled_at) { console.error('Turn on multifactor authentication for that account first.'); process.exit(1); }
await c.query('begin');
await c.query(`insert into admin_role_assignments(user_id, role_id) select $1, id from admin_roles where key = 'super_admin'`, [u.id]);
// The founding network is a normal association row marked founding. Its status stays provisioning until the platform owner activates it.
const slug = process.env.DEFAULT_ASSOCIATION_SLUG ?? 'the-net';
let a = (await c.query('select id from associations where founding')).rows[0];
if (!a) a = (await c.query(`insert into associations(slug, name, founding, owner_user_id, created_by) values ($1, 'THE NET', true, $2, $2) returning id`, [slug, u.id])).rows[0];
await c.query(`insert into admin_role_assignments(user_id, role_id, association_id) select $1, id, $2 from admin_roles where key = 'association_owner'`, [u.id, a.id]);
await c.query(`insert into audit_log(actor_user_id, actor_kind, action, target_type, target_id, detail) values (null, 'system', 'admin.bootstrap_super_admin', 'user', $1, '{}')`, [u.id]);
await c.query('commit');
console.log('Super administrator granted to', email);
await c.end();
