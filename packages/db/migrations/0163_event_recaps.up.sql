-- V30 0058 event recaps, ported. Photos and videos come from the host business media library (on-site uploads, scanned).
-- The YouTube and Vimeo recording links of V30 are left out: Steven, 19 December 2026 02:40 UTC, on-site uploads only.
alter table event_media add column caption text not null default '' check(length(caption)<=500),
 add column rights_confirmed_by uuid references users(id) on delete set null,
 add column rights_confirmed_at timestamptz,
 add column recap_state text not null default 'visible' check(recap_state in ('visible','withdrawn','removed')),
 add column removed_reason text check(length(removed_reason)<=500),
 add column added_at timestamptz not null default now();
create function app.event_recap_visible(eid uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select 1 from events e where e.id=eid and e.association_id=app.cur_assoc() and e.status in ('published','completed')
 and e.ends_at<=now() and (e.visibility='public' or app.active_member()))
$$;
create function app.event_recap_host(eid uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select app.event_invite_host(eid) and exists(select 1 from events e where e.id=eid and e.status in ('published','completed') and e.ends_at<=now())
$$;
create function app.event_recap_staff(eid uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select app.event_in_assoc(eid) and app.has_perm('content.moderate')
$$;
create function app.event_recap_asset(eid uuid,aid uuid,k text) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select 1 from events e join media_assets a on a.business_id=e.organizer_business_id
  where e.id=eid and e.association_id=app.cur_assoc() and a.id=aid and a.status='ready' and a.visibility=e.visibility
   and ((k='photo' and a.kind='image') or (k in ('video','recording') and a.kind='video')))
$$;
drop policy em_read on event_media;
drop policy em_write on event_media;
create policy em_recap_read on event_media for select using (
 app.event_recap_host(event_id) or app.event_recap_staff(event_id) or
 (app.event_recap_visible(event_id) and recap_state='visible' and rights_confirmed_at is not null and app.event_recap_asset(event_id,asset_id,kind)));
create policy em_recap_insert on event_media for insert with check(app.event_recap_host(event_id) and rights_confirmed_by=app.uid() and rights_confirmed_at is not null and recap_state='visible' and app.event_recap_asset(event_id,asset_id,kind));
create policy em_recap_update on event_media for update using((app.event_recap_host(event_id) and recap_state<>'removed') or app.event_recap_staff(event_id))
 with check((app.event_recap_host(event_id) and recap_state<>'removed' and (recap_state='withdrawn' or app.event_recap_asset(event_id,asset_id,kind))) or app.event_recap_staff(event_id));
revoke all on function app.event_recap_visible(uuid),app.event_recap_host(uuid),app.event_recap_staff(uuid),app.event_recap_asset(uuid,uuid,text) from public;
select app.grant_runtime();
