-- V30 0040 + 0052, fitted to this build's Spotlight workflow (draft, pending_approval, scheduled, published, expired, archived, withdrawn).
-- The business owner approves the exact headline and story before THE NET may schedule it. Any change to what is shown makes a new revision
-- and clears that approval; a scheduled spotlight goes back for approval.
create function app.spotlight_release_has_consent(i uuid, b uuid, released timestamptz)
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from spotlight_interviews where id = i and business_id = b
    and association_id = app.cur_assoc() and status = 'approved'
    and honoree_consent_at is not null and released >= honoree_consent_at)
$$;

alter table spotlight_features add column editorial_revision integer not null default 1 check (editorial_revision > 0);
alter table spotlight_features add column editorial_approved_revision integer;
alter table spotlight_features add column editorial_approved_at timestamptz;
alter table spotlight_features add column editorial_approved_by uuid references users(id) on delete set null;
alter table spotlight_features add column legacy_release boolean not null default false;
-- Spotlights already approved by the office keep running under the interview consent they had.
update spotlight_features set legacy_release = true where status in ('scheduled', 'published', 'expired', 'archived');
alter table spotlight_features add constraint editorial_approval_consistent
  check ((editorial_approved_revision is null and editorial_approved_at is null) or
         (editorial_approved_revision is not null and editorial_approved_revision = editorial_revision and editorial_approved_at is not null));

create function app.spotlight_editorial_change() returns trigger language plpgsql set search_path = public as $$
begin
  if row(new.headline, new.story, new.video_url, new.cover_url, new.interview_id, new.business_id, new.month)
     is distinct from row(old.headline, old.story, old.video_url, old.cover_url, old.interview_id, old.business_id, old.month) then
    new.editorial_revision = old.editorial_revision + 1;
    new.editorial_approved_revision = null; new.editorial_approved_at = null; new.editorial_approved_by = null;
    new.legacy_release = false;
    if new.status = 'scheduled' then new.status = 'pending_approval'; new.approved_by = null; new.approved_at = null; end if;
  end if;
  return new;
end $$;
create trigger spotlight_editorial_change before update on spotlight_features for each row execute function app.spotlight_editorial_change();

-- Owner-only review of one exact revision. Taking approval back from a scheduled spotlight stops it from running.
create function app.review_spotlight_editorial(fid uuid, rev integer, approve boolean) returns text
language plpgsql security definer set search_path = public as $$
declare f spotlight_features%rowtype; i spotlight_interviews%rowtype;
begin
  select * into f from spotlight_features where id = fid and association_id = app.cur_assoc() for update;
  if not found or app.biz_role(f.business_id) is distinct from 'owner' then return 'not_found'; end if;
  if f.status not in ('draft', 'pending_approval', 'scheduled') then return 'not_editable'; end if;
  if f.editorial_revision <> rev then return 'stale_revision'; end if;
  if approve then
    if not app.biz_listed(f.business_id) then return 'not_active_member'; end if;
    select * into i from spotlight_interviews where id = f.interview_id and business_id = f.business_id and association_id = f.association_id for update;
    if not found or i.status <> 'approved' or i.honoree_consent_at is null then return 'consent_required'; end if;
    if f.editorial_approved_revision = rev then return 'unchanged'; end if;
    update spotlight_features set editorial_approved_revision = rev, editorial_approved_at = clock_timestamp(), editorial_approved_by = app.uid() where id = fid;
  else
    if f.editorial_approved_revision is null and not f.legacy_release then return 'unchanged'; end if;
    update spotlight_features set editorial_approved_revision = null, editorial_approved_at = null, editorial_approved_by = null, legacy_release = false,
      status = case when status = 'scheduled' then 'pending_approval' else status end,
      approved_by = case when status = 'scheduled' then null else approved_by end,
      approved_at = case when status = 'scheduled' then null else approved_at end
      where id = fid;
  end if;
  return 'ok';
end $$;
revoke all on function app.review_spotlight_editorial(uuid, integer, boolean) from public;
grant execute on function app.review_spotlight_editorial(uuid, integer, boolean) to thenet_app;
select app.grant_runtime();
