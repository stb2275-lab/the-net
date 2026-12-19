-- V30 0054. spotlight_features.archived_at already exists here (0048), so it is added only if missing and kept on the way down.
alter table crm_contacts add column manual_member_link boolean not null default false;
alter table crm_contacts add constraint crm_manual_member_link_valid check (not manual_member_link or (linked_business_id is not null and linked_user_id is null));
-- Also normalize FK-driven nullification on business deletion or a later authenticated link.
create function app.normalize_manual_member_link() returns trigger language plpgsql as $$
begin
 if new.linked_business_id is null or new.linked_user_id is not null then new.manual_member_link=false; end if;
 return new;
end $$;
create trigger crm_manual_member_link_normalize before update of linked_business_id,linked_user_id on crm_contacts for each row execute function app.normalize_manual_member_link();
alter table spotlight_features add column if not exists archived_at timestamptz;

-- A CRM-originated feature retains provenance without exposing the private contact in the public feature.
create table spotlight_crm_sources (
  feature_id uuid primary key references spotlight_features(id) on delete cascade,
  crm_business_id uuid not null references businesses(id) on delete cascade,
  contact_id uuid references crm_contacts(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table spotlight_crm_sources enable row level security;
create policy spotlight_crm_source_read on spotlight_crm_sources for select using (
 app.has_perm('spotlight.manage') and app.biz_in_assoc(crm_business_id) and app.biz_role(crm_business_id) in ('owner','manager')
);
create policy spotlight_crm_source_insert on spotlight_crm_sources for insert with check (
 app.has_perm('spotlight.manage') and app.biz_in_assoc(crm_business_id) and app.biz_role(crm_business_id) in ('owner','manager')
 and exists(select 1 from crm_contacts c join spotlight_features f on f.id=feature_id
  where c.id=contact_id and c.business_id=crm_business_id and c.linked_business_id=f.business_id
  and c.archived_at is null and c.merged_into is null and f.association_id=app.cur_assoc())
);
select app.grant_runtime();
