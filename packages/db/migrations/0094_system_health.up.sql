-- RR-107 (PROMPT 18 S25-0608): the system health view on the admin console. The app's database role cannot read the migration list or the
-- background job tables, so this definer function reads them for administrators with security.manage and returns figures only.
-- It is plpgsql so it still works where the job tables do not exist yet (no worker has started on that database).
create function app.system_health() returns json language plpgsql stable security definer set search_path = public as $$
declare
  out json; mig json; jobs json := '[]'::json; msgs json;
begin
  if not app.has_perm('security.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  select json_build_object('applied', count(*), 'latest', max(id), 'latestAt', max(applied_at)) into mig from schema_migrations;
  if to_regclass('pgboss.job') is not null then
    execute $q$
      select coalesce(json_agg(q order by q.name), '[]'::json) from (
        select j.name,
          count(*) filter (where j.state in ('created', 'retry'))::int waiting,
          min(j.created_on) filter (where j.state in ('created', 'retry') and j.start_after <= now()) oldest_due,
          count(*) filter (where j.state = 'active')::int running,
          count(*) filter (where j.state = 'failed' and j.completed_on > now() - interval '24 hours')::int failed_24h,
          count(*) filter (where j.state = 'completed' and j.completed_on > now() - interval '24 hours')::int completed_24h,
          max(j.completed_on) filter (where j.state = 'completed') last_completed
        from pgboss.job j where j.name not like '\_\_%' group by j.name) q
    $q$ into jobs;
  end if;
  select json_build_object(
      'queued', count(*) filter (where status = 'queued'), 'held', count(*) filter (where status = 'held'),
      'failed', count(*) filter (where status in ('failed', 'bounced')),
      'sent24h', count(*) filter (where coalesce(delivered_at, sent_at) > now() - interval '24 hours'),
      'oldestQueued', min(created_at) filter (where status = 'queued'))
    into msgs from outbound_messages;
  select json_build_object('database', json_build_object('now', now(), 'version', current_setting('server_version'), 'sizeBytes', pg_database_size(current_database())),
    'migrations', mig, 'jobs', jobs, 'messages', msgs) into out;
  return out;
end;
$$;

select app.grant_runtime();
