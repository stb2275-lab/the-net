# Database backup and restore

This procedure covers the PostgreSQL 16 database behind the THE NET API, website and apps. It was run end to end on the development database on 16 December 2026; the results are at the end.

The backup schedule, how long copies are kept, and where they are stored off the server are decisions for the platform owner. They are not set here.

## What a full backup is made of

A complete backup has four parts. All four are needed to bring the platform back.

1. The database dump, in PostgreSQL custom format, taken with the owner role.
2. The role definitions (thenet_owner and thenet_app), without passwords.
3. The field encryption key (FIELD_ENCRYPTION_KEY). Encrypted columns, such as message bodies and private numbers, cannot be read without it. Keep it in the secret store, never in the same place as the dump.
4. The object storage bucket (S3_BUCKET) that holds uploaded photos, documents and media. The database holds only the object keys. Copy the bucket with the storage provider's own copy or versioning tools.

## Taking a backup

Run from a machine that can reach the database. Replace the connection strings with the real ones from the secret store.

```
pg_dump "$DATABASE_URL_OWNER" --format=custom --file=thenet-$(date -u +%Y%m%dT%H%MZ).dump
pg_dumpall --globals-only --no-role-passwords > thenet-roles-$(date -u +%Y%m%d).sql
sha256sum thenet-*.dump thenet-roles-*.sql > thenet-backup.sha256
```

pg_dumpall needs a superuser connection. The dump itself needs only the owner role. Store the three files together, and the encryption key separately.

## Restoring

Restore into a new, empty database first. Never restore over the live database without the owner's written approval, because a restore replaces the records in it.

1. Check the files: `sha256sum -c thenet-backup.sha256`
2. If the roles do not exist on the target server, create them from the roles file, then set their passwords from the secret store.
3. Create the empty database, owned by the owner role:
   `createdb --owner=thenet_owner thenet_restore`
4. Restore:
   `pg_restore --dbname=postgres://thenet_owner:...@host/thenet_restore --no-owner --role=thenet_owner --exit-on-error thenet-YYYYMMDDTHHMMZ.dump`
5. Check the migration state. This must report every migration as applied and must apply nothing new:
   `DATABASE_URL_OWNER=postgres://thenet_owner:...@host/thenet_restore npx tsx packages/db/src/cli.ts status`
6. Check the restored copy (queries below).
7. Point a test API at the restored database with the same FIELD_ENCRYPTION_KEY and confirm it answers /health and a member list.
8. Only after these checks pass, and with the owner's approval, switch the API's DATABASE_URL and DATABASE_URL_OWNER to the restored database.

## Checks after a restore

Run each against the source and the restored copy. They must match.

```
select count(*) from schema_migrations;
select * from app.audit_verify();          -- ok must be true
select count(*) from audit_log;
select count(*) from pg_policies;          -- row level security policies
select has_table_privilege('thenet_app', 'businesses', 'select');
```

Row counts for every table in the public and app schemas must also match. One way to list them:

```
select string_agg(format('select %L t, count(*) n from %I.%I', n.nspname||'.'||c.relname, n.nspname, c.relname), ' union all ' order by 1)
from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname in ('public', 'app');
```

Run the statement it returns on both databases and compare the output.

## Development run of 16 December 2026

Source: thenet_dev at migration 0035, restored into thenet_restore_check on the same server.

| Check | Source | Restored |
|---|---|---|
| Dump size | 1,292,492 bytes | |
| pg_restore exit code | | 0 |
| Tables compared | 205 | 205, all row counts identical |
| schema_migrations rows | 35 | 35 |
| Migration status after restore | | all 35 applied, none pending |
| app.audit_verify() | ok | ok |
| audit_log rows | 618 | 618 |
| Row level security policies | 511 | 511 |
| thenet_app select on businesses | yes | yes |
| API on the restored copy | | /health ok, member list returned |

The test copy was dropped after the run.

## Not covered

Point-in-time recovery (continuous WAL archiving) depends on the hosting provider and is not set up, because no production database exists yet. The object storage bucket was not part of the development run, because no bucket is configured in development (uploads answer storage_not_configured there).
