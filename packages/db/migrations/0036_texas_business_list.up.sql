-- Texas business marketing in the CRM (Steven 2026-12-16: "in the CRM make sure we can market all buisness in the texas area";
-- card answer "Texas public list plus regions"). A business loads a list it has the right to use, such as the Texas Comptroller's
-- Active Sales Tax Permit Holders file, into its own private CRM as companies, then picks them by county, city, ZIP, NAICS or a saved region.
alter table crm_companies
  add column street text,
  add column city text,
  add column county text,
  add column state text,
  add column zip text,
  add column naics text,
  add column external_id text,
  add column list_source text,
  add column do_not_contact boolean not null default false,
  add column do_not_contact_reason text;
alter table crm_companies add constraint crm_companies_zip_chk check (zip is null or zip ~ '^[0-9]{5}(-[0-9]{4})?$');
alter table crm_companies add constraint crm_companies_naics_chk check (naics is null or naics ~ '^[0-9]{2,6}$');
create unique index crm_companies_external on crm_companies(business_id, external_id) where external_id is not null;
create index crm_companies_place on crm_companies(business_id, state, county, city, zip) where archived_at is null;

-- A saved region is a named set of counties, cities and ZIP prefixes taken from the business's own list. No county list is built in.
create table crm_regions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  counties text[] not null default '{}',
  cities text[] not null default '{}',
  zip_prefixes text[] not null default '{}',
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, name),
  check (cardinality(counties) + cardinality(cities) + cardinality(zip_prefixes) between 1 and 500)
);
create trigger crm_regions_touch before update on crm_regions for each row execute function app.touch();
alter table crm_regions enable row level security;
create policy crg_r on crm_regions for select using (app.crm_read(business_id, null));
create policy crg_i on crm_regions for insert with check (app.biz_role(business_id) in ('owner','manager') and app.biz_in_assoc(business_id) and created_by = app.uid());
create policy crg_u on crm_regions for update using (app.biz_role(business_id) in ('owner','manager'));
create policy crg_d on crm_regions for delete using (app.biz_role(business_id) in ('owner','manager'));
select app.grant_runtime();
