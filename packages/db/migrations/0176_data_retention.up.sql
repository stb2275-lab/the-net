-- RR-231 (C21-0362, V30I-0728, EIE-0606): data retention by category. The office sets how long each kind of short-lived record is kept
-- (blank keeps it forever, the default for every category). A dry-run plan shows how many rows each setting would remove before anything
-- is removed. Only these four categories can ever be removed this way; payments, CRM deals and revenue, referrals, agreements, consent
-- records and the audit log are not in the list, so nothing financial or referral-related can be orphaned. Automation messages
-- (template crm_*) are always kept because the per-contact message limit counts them.
create table retention_policies (
  category text primary key check (category in ('read_notifications', 'finished_messages', 'page_visits', 'ad_counts')),
  keep_days int,
  min_days int not null,
  updated_by uuid references users(id) on delete set null,
  updated_at timestamptz,
  reason text check (reason is null or length(reason) between 10 and 500),
  check (keep_days is null or keep_days between min_days and 3650)
);
insert into retention_policies (category, min_days) values ('read_notifications', 30), ('finished_messages', 30), ('page_visits', 400), ('ad_counts', 400);
alter table retention_policies enable row level security;
create policy retention_read on retention_policies for select using (app.has_perm('security.manage'));

create function app.retention_count(cat text, days int) returns bigint language plpgsql stable security definer set search_path = public as $$
declare cutoff timestamptz := now() - make_interval(days => days); n bigint;
begin
  if cat = 'read_notifications' then select count(*) into n from notifications where read_at is not null and created_at < cutoff;
  elsif cat = 'finished_messages' then select count(*) into n from outbound_messages where status in ('sent', 'delivered', 'failed', 'suppressed', 'bounced')
    and created_at < cutoff and template_key not like 'crm\_%';
  elsif cat = 'page_visits' then select count(*) into n from page_views where day < cutoff::date;
  elsif cat = 'ad_counts' then select (select count(*) from ad_impressions where day < cutoff::date) + (select count(*) from ad_clicks where day < cutoff::date) into n;
  else raise exception 'unknown category' using errcode = '22023'; end if;
  return n;
end $$;
revoke all on function app.retention_count(text, int) from public;

-- The plan: every category with its setting, the shortest allowed setting, and how many rows the setting (or a proposed one) would remove now.
create function app.retention_plan(proposed jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare out jsonb;
begin
  if not app.has_perm('security.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  select jsonb_agg(jsonb_build_object('category', p.category, 'keepDays', p.keep_days, 'minDays', p.min_days,
      'updatedAt', p.updated_at, 'reason', p.reason,
      'wouldRemove', case when coalesce((proposed->>p.category)::int, p.keep_days) is null then 0
        else app.retention_count(p.category, greatest(p.min_days, coalesce((proposed->>p.category)::int, p.keep_days))) end)
    order by array_position(array['read_notifications', 'finished_messages', 'page_visits', 'ad_counts'], p.category)) into out
  from retention_policies p;
  return out;
end $$;
revoke all on function app.retention_plan(jsonb) from public;

-- Removes the rows older than the category's setting. Staff with security.manage, or the scheduled job running as the owner role.
create function app.retention_apply(cat text) returns bigint language plpgsql security definer set search_path = public as $$
declare d int; cutoff timestamptz; n bigint := 0; m bigint;
begin
  if session_user = 'thenet_app' and not app.has_perm('security.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  select keep_days into d from retention_policies where category = cat;
  if not found then raise exception 'unknown category' using errcode = '22023'; end if;
  if d is null then return 0; end if;
  cutoff := now() - make_interval(days => d);
  if cat = 'read_notifications' then delete from notifications where read_at is not null and created_at < cutoff; get diagnostics n = row_count;
  elsif cat = 'finished_messages' then delete from outbound_messages where status in ('sent', 'delivered', 'failed', 'suppressed', 'bounced')
    and created_at < cutoff and template_key not like 'crm\_%'; get diagnostics n = row_count;
  elsif cat = 'page_visits' then delete from page_views where day < cutoff::date; get diagnostics n = row_count;
  elsif cat = 'ad_counts' then
    delete from ad_impressions where day < cutoff::date; get diagnostics n = row_count;
    delete from ad_clicks where day < cutoff::date; get diagnostics m = row_count; n := n + m;
  end if;
  return n;
end $$;
revoke all on function app.retention_apply(text) from public;

create function app.retention_set(cat text, days int, why text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.has_perm('security.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  update retention_policies set keep_days = days, reason = why, updated_by = app.uid(), updated_at = now() where category = cat;
  if not found then raise exception 'unknown category' using errcode = '22023'; end if;
end $$;
revoke all on function app.retention_set(text, int, text) from public;
select app.grant_runtime();
