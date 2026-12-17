-- Member texts in test mode (ported from the V8 engineering source, 0037 and 0046). Test batches never enter the provider outbox.
create table member_text_preferences (
 association_id uuid not null default app.cur_assoc() references associations(id),
 user_id uuid not null references users(id) on delete cascade,
 phone_e164 text,
 updates boolean not null default false,
 events boolean not null default false,
 changed_at timestamptz not null default now(),
 primary key(association_id,user_id),
 check (not (updates or events) or (phone_e164 is not null and phone_e164 ~ '^\+[1-9][0-9]{7,14}$'))
);
create table member_text_consent_history (
 id bigint generated always as identity primary key,
 association_id uuid not null default app.cur_assoc() references associations(id),
 user_id uuid not null references users(id) on delete cascade,
 phone_e164 text, updates boolean not null, events boolean not null,
 text_version text not null, text_shown text not null,
 recorded_at timestamptz not null default now()
);
create trigger member_text_consent_append_only before update or delete on member_text_consent_history for each row execute function app.append_only();
create table member_text_tests (
 id uuid primary key default gen_random_uuid(),
 association_id uuid not null default app.cur_assoc() references associations(id),
 created_by uuid not null references users(id),
 topic text not null check(topic in ('updates','events')),
 body_enc text not null,
 audience jsonb not null,
 recipient_digest text not null,
 matching_count int not null,
 eligible_count int not null,
 recorded_at timestamptz,
 created_at timestamptz not null default now(),
 check (matching_count >= eligible_count and eligible_count >= 0)
);
alter table member_text_preferences enable row level security;
alter table member_text_consent_history enable row level security;
alter table member_text_tests enable row level security;
create policy mt_pref_select on member_text_preferences for select using (association_id=app.cur_assoc() and (user_id=app.uid() or app.has_perm('members.message')));
create policy mt_pref_insert on member_text_preferences for insert with check (association_id=app.cur_assoc() and user_id=app.uid());
create policy mt_pref_update on member_text_preferences for update using (association_id=app.cur_assoc() and user_id=app.uid()) with check (association_id=app.cur_assoc() and user_id=app.uid());
create policy mt_hist_read on member_text_consent_history for select using (association_id=app.cur_assoc() and user_id=app.uid());
create policy mt_hist_insert on member_text_consent_history for insert with check (association_id=app.cur_assoc() and user_id=app.uid());
create policy mt_test_read on member_text_tests for select using (association_id=app.cur_assoc() and app.has_perm('members.message'));
create policy mt_test_insert on member_text_tests for insert with check (association_id=app.cur_assoc() and created_by=app.uid() and app.has_perm('members.message'));
create policy mt_test_update on member_text_tests for update using (association_id=app.cur_assoc() and created_by=app.uid() and app.has_perm('members.message')) with check (association_id=app.cur_assoc() and created_by=app.uid() and app.has_perm('members.message'));
-- Only member-office administrators may check eligibility for members, no raw numbers returned.
create function app.member_text_eligible(ids uuid[], topic text)
returns table(user_id uuid, phone_digest text) language sql stable security definer set search_path=public as $$
  select distinct on (u.phone_e164) u.id, encode(digest(u.phone_e164,'sha256'),'hex')
  from users u join member_text_preferences p on p.user_id=u.id and p.association_id=app.cur_assoc()
  where app.has_perm('members.message') and u.id=any(ids) and app.user_in_assoc(u.id)
    and u.status='active' and u.phone_verified_at is not null and u.phone_e164=p.phone_e164
    and case topic when 'updates' then p.updates when 'events' then p.events else false end
    and not app.is_suppressed(u.phone_e164,'sms')
  order by u.phone_e164,u.id
$$;
revoke all on function app.member_text_eligible(uuid[],text) from public;
grant execute on function app.member_text_eligible(uuid[],text) to thenet_app;

alter table member_text_tests add column scheduled_at timestamptz;
alter table member_text_tests add column cancelled_at timestamptz;
alter table member_text_tests add constraint member_text_test_terminal_state check(recorded_at is null or cancelled_at is null);
-- The member office (members.message) reaches people registered for an upcoming event without reading other registration details.
create function app.event_audience(ev uuid, going_only boolean) returns setof uuid language sql stable security definer set search_path=public as $$
  select distinct r.user_id from event_registrations r join events e on e.id = r.event_id
  where app.has_perm('members.message') and e.id = ev and e.association_id = app.cur_assoc() and r.user_id is not null
    and r.status = any(case when going_only then array['confirmed'] else array['confirmed','waitlisted'] end)
$$;
create function app.event_audience_options() returns table(id uuid, title text, starts_at timestamptz) language sql stable security definer set search_path=public as $$
  select e.id, e.title, e.starts_at from events e where app.has_perm('members.message') and e.association_id = app.cur_assoc() and e.status = 'published' and e.starts_at > now()
  order by e.starts_at limit 50
$$;
revoke all on function app.event_audience(uuid, boolean) from public;
revoke all on function app.event_audience_options() from public;
grant execute on function app.event_audience(uuid, boolean) to thenet_app;
grant execute on function app.event_audience_options() to thenet_app;
select app.grant_runtime();
