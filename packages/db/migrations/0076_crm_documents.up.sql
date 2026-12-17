-- CRM documents (S25-0425): files kept with a business's contact or deal (quotes, signed forms, proposals).
-- The same file checks as the grant vault apply: allowed types, file signature, 5 MB, SHA-256 recorded, scanner when one is set up.
create table crm_documents (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references businesses(id) on delete cascade,
 contact_id uuid references crm_contacts(id) on delete cascade,
 opportunity_id uuid references crm_opportunities(id) on delete cascade,
 title text not null check(length(title) between 1 and 200),
 filename text not null check(length(filename) <= 140),
 content_type text not null check(length(content_type) <= 120),
 bytes bytea not null,
 size_bytes int not null,
 sha256 text not null,
 scanned boolean not null default false,
 uploaded_by uuid not null references users(id),
 created_at timestamptz not null default now(),
 check (contact_id is not null or opportunity_id is not null)
);
create index crm_documents_contact on crm_documents(contact_id) where contact_id is not null;
create index crm_documents_opp on crm_documents(opportunity_id) where opportunity_id is not null;
alter table crm_documents enable row level security;
-- A reader sees a document only when they can see the contact or deal it is kept with (sales representatives see their own).
create policy cdoc_r on crm_documents for select using (app.crm_read(business_id, null)
  and (contact_id is null or exists (select 1 from crm_contacts c where c.id = contact_id))
  and (opportunity_id is null or exists (select 1 from crm_opportunities o where o.id = opportunity_id)));
create policy cdoc_i on crm_documents for insert with check (app.crm_write(business_id, null) and app.biz_in_assoc(business_id) and uploaded_by = app.uid());
create policy cdoc_d on crm_documents for delete using (uploaded_by = app.uid() or app.biz_role(business_id) in ('owner','manager'));
select app.grant_runtime();
