-- RR-63 (V8 0038 and 0041, simple form): members file privacy requests (copy of account data, correction of name or headline, opt out of sale or sharing),
-- confirm them with their password, and member support fulfils them. Account deletion keeps its own flow (0050). Businesses can leave matchmaking.
alter table privacy_requests add column subject_verified_at timestamptz;
alter table privacy_requests add column fulfilled_at timestamptz;
alter table privacy_requests add column export_enc text;
alter table privacy_requests add column export_expires_at timestamptz;
alter table privacy_requests add column correction jsonb;
alter table privacy_requests add column resolution_note text check (length(resolution_note) <= 2000);
alter table privacy_requests add constraint privacy_export_pair check ((export_enc is null) = (export_expires_at is null));
alter table businesses add column match_discovery_enabled boolean not null default true;

drop policy pr_self on privacy_requests;
create policy privacy_self_read on privacy_requests for select using (user_id = app.uid());
create policy privacy_self_create on privacy_requests for insert with check (user_id = app.uid() and status = 'received' and subject_verified_at is null and export_enc is null and fulfilled_at is null);
create policy privacy_staff_read on privacy_requests for select using (app.has_perm('support.manage'));
create policy privacy_staff_review on privacy_requests for update using (app.has_perm('support.manage')) with check (app.has_perm('support.manage'));

-- The API checks the password first; this marks the caller's own open request as confirmed by the account holder.
create function app.privacy_subject_verified(p uuid) returns boolean language plpgsql security definer set search_path = public as $f$
begin
  update privacy_requests set subject_verified_at = now(), status = case when status = 'received' then 'verifying' else status end
   where id = p and user_id = app.uid() and status in ('received', 'verifying', 'in_progress');
  return found;
end $f$;

-- Member support builds the copy of a confirmed export request. Lists exactly what is included; no password, session, payment or other members' data.
create function app.privacy_account_snapshot(p uuid) returns jsonb language plpgsql stable security definer set search_path = public as $f$
declare uid uuid;
begin
  if not app.has_perm('support.manage') then raise exception 'permission_denied' using errcode = '42501'; end if;
  select user_id into uid from privacy_requests where id = p and kind = 'export' and status = 'in_progress' and subject_verified_at > now() - interval '7 days';
  if uid is null then raise exception 'verified_export_required' using errcode = '22023'; end if;
  return jsonb_build_object('scope', 'account profile, business memberships, consent history, follows, mutes, privacy requests', 'generatedAt', now(),
    'profile', (select to_jsonb(x) from (select id, email, display_name, headline, locale, time_zone, email_verified_at, created_at from users where id = uid) x),
    'businessMemberships', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (select m.business_id, b.display_name business, m.role, m.status from business_members m join businesses b on b.id = m.business_id where m.user_id = uid) x),
    'consents', (select coalesce(jsonb_agg(to_jsonb(x) order by x.recorded_at), '[]'::jsonb) from (select channel, purpose, granted, source, text_shown, recorded_at from consent_records where user_id = uid) x),
    'follows', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (select target_type, target_id, created_at from follows where follower_id = uid) x),
    'mutes', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (select target_type, target_key from mutes where user_id = uid) x),
    'privacyRequests', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (select id, kind, status, created_at, completed_at, resolution_note from privacy_requests where user_id = uid) x));
end $f$;

-- Member support applies a confirmed correction of display name or headline.
create function app.privacy_apply_correction(p uuid) returns boolean language plpgsql security definer set search_path = public as $f$
declare r privacy_requests%rowtype;
begin
  if not app.has_perm('support.manage') then raise exception 'permission_denied' using errcode = '42501'; end if;
  select * into r from privacy_requests where id = p and kind = 'correct' and status = 'in_progress' and subject_verified_at > now() - interval '7 days' for update;
  if not found or r.correction is null or r.fulfilled_at is not null then return false; end if;
  update users set display_name = coalesce(nullif(r.correction->>'displayName', ''), display_name),
    headline = case when r.correction ? 'headline' then r.correction->>'headline' else headline end where id = r.user_id;
  return found;
end $f$;
insert into notification_event_defaults values ('privacy.request','immediate','off','immediate','off') on conflict do nothing;
select app.grant_runtime();
