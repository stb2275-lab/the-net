-- Saved contact segments (S25-0430): a named contact search (text, tag, owner, source) that a business saves and reopens.
-- A segment stores the filter only; the contact list is worked out fresh each time it is opened.
create table crm_segments (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references businesses(id) on delete cascade,
 name text not null check(length(name) between 1 and 80),
 filter jsonb not null default '{}'::jsonb check(jsonb_typeof(filter) = 'object'),
 created_by uuid not null references users(id),
 created_at timestamptz not null default now(),
 unique(business_id, name)
);
alter table crm_segments enable row level security;
create policy seg_r on crm_segments for select using (app.crm_read(business_id, null));
create policy seg_i on crm_segments for insert with check (app.crm_write(business_id, null) and app.biz_in_assoc(business_id) and created_by = app.uid());
create policy seg_d on crm_segments for delete using (created_by = app.uid() or app.biz_role(business_id) in ('owner','manager'));
select app.grant_runtime();
