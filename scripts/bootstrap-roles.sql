-- Run once per environment as a database administrator before the first migration:
--   psql "$ADMIN_DATABASE_URL" -v app_password="$THENET_APP_DB_PASSWORD" -f scripts/bootstrap-roles.sql
-- thenet_owner owns the schema and runs migrations and background jobs.
-- thenet_app is the API runtime role. It has no BYPASSRLS, so row level security applies to every request.
select format('create role thenet_app login password %L nobypassrls', :'app_password')
where not exists (select 1 from pg_roles where rolname = 'thenet_app') \gexec
