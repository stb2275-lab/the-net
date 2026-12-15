-- Fan-out from an in-app notification to push, email and SMS according to each member's preferences.
-- Runs as security definer because the notified member is usually not the member whose action raised it.
create table notification_event_defaults (
  event_key text primary key,
  in_app text not null, push text not null, email text not null, sms text not null
);
insert into notification_event_defaults values
 ('lead.new','immediate','immediate','immediate','off'), ('message.new','immediate','immediate','daily','off'),
 ('introduction.new','immediate','immediate','immediate','off'), ('referral.request','immediate','immediate','immediate','off'),
 ('post.comment','immediate','immediate','daily','off'), ('post.mention','immediate','immediate','daily','off'),
 ('follower.new','immediate','off','weekly','off'), ('event.upcoming','immediate','immediate','immediate','off'),
 ('event.registration','immediate','off','immediate','off'), ('spotlight.selected','immediate','immediate','immediate','off'),
 ('spotlight.published','immediate','immediate','immediate','off'), ('sponsor.renewal','immediate','off','immediate','off'),
 ('membership.renewal','immediate','off','immediate','off'), ('payment.failed','immediate','immediate','immediate','off'),
 ('bid.deadline','immediate','immediate','daily','off'), ('grant.deadline','immediate','immediate','daily','off'),
 ('crm.followup','immediate','immediate','daily','off'), ('collaboration.request','immediate','immediate','daily','off'),
 ('moderation.decision','immediate','off','immediate','off');

alter table users add column phone_e164 text check (phone_e164 is null or phone_e164 ~ '^\+[1-9][0-9]{7,14}$');
alter table users add column phone_verified_at timestamptz;

create or replace function app.pref(u uuid, ev text, ch text) returns text language sql stable security definer set search_path = public as $$
  select coalesce((select mode from notification_preferences where user_id = u and event_key = ev and channel = ch),
    (select case ch when 'in_app' then in_app when 'push' then push when 'email' then email else sms end from notification_event_defaults where event_key = ev), 'off') $$;

-- Latest consent decision per channel for a user.
create or replace function app.has_consent(u uuid, ch text) returns bigint language sql stable security definer set search_path = public as $$
  select id from (select id, granted from consent_records where user_id = u and channel = ch order by recorded_at desc, id desc limit 1) x where granted $$;

create or replace function app.queue_notification_delivery(nid uuid) returns void language plpgsql security definer set search_path = public as $$
declare n record; u record; tokens text[]; sms_consent bigint;
begin
  select * into n from notifications where id = nid;
  select id, email, locale, status, phone_e164, phone_verified_at into u from users where id = n.user_id;
  if u.status <> 'active' then return; end if;
  if app.pref(u.id, n.event_key, 'push') = 'immediate' then
    for tokens in select array_agg(expo_push_token) from push_devices where user_id = u.id and revoked_at is null loop
      if tokens is not null then
        insert into outbound_messages(user_id, channel, to_address, template_key, locale, subject, body_text, dedupe_key)
        select u.id, 'push', tok, n.event_key, u.locale, n.title, coalesce(n.body, ''), 'push:' || nid || ':' || tok from unnest(tokens) tok
        on conflict (dedupe_key) do nothing;
      end if;
    end loop;
  end if;
  if app.pref(u.id, n.event_key, 'email') = 'immediate' then
    insert into outbound_messages(user_id, channel, to_address, template_key, locale, subject, body_text, dedupe_key, status)
    values (u.id, 'email', lower(u.email), n.event_key, u.locale, n.title, coalesce(n.body, '') || case when n.link is not null then E'\n\n' || n.link else '' end,
      'email:' || nid, case when app.is_suppressed(u.email, 'email') then 'suppressed' else 'queued' end)
    on conflict (dedupe_key) do nothing;
  end if;
  sms_consent := app.has_consent(u.id, 'sms');
  if app.pref(u.id, n.event_key, 'sms') = 'immediate' and u.phone_verified_at is not null and sms_consent is not null then
    insert into outbound_messages(user_id, channel, to_address, template_key, locale, body_text, dedupe_key, consent_record_id, status)
    values (u.id, 'sms', u.phone_e164, n.event_key, u.locale, left(n.title || ' ' || coalesce(n.link, ''), 300), 'sms:' || nid, sms_consent,
      case when app.is_suppressed(u.phone_e164, 'sms') then 'suppressed' else 'queued' end)
    on conflict (dedupe_key) do nothing;
  end if;
end $$;

-- Creates a notification for any member (the recipient is usually not the person whose action raised it) and fans it out.
-- Returns null when the dedupe key was already used, so retries never notify twice.
create or replace function app.notify(u uuid, ev text, ttl text, bdy text, lnk text, dat jsonb, dk text) returns uuid language plpgsql security definer set search_path = public as $$
declare nid uuid;
begin
  if app.pref(u, ev, 'in_app') = 'off' and app.pref(u, ev, 'push') = 'off' and app.pref(u, ev, 'email') = 'off' then return null; end if;
  insert into notifications(user_id, event_key, title, body, link, data, dedupe_key) values (u, ev, ttl, bdy, lnk, coalesce(dat, '{}'), dk)
    on conflict (user_id, dedupe_key) do nothing returning id into nid;
  if nid is not null then perform app.queue_notification_delivery(nid); end if;
  return nid;
end $$;

alter table notification_event_defaults enable row level security;
create policy ned_read on notification_event_defaults for select using (true);
select app.grant_runtime();
