drop table if exists crm_regions;
drop index if exists crm_companies_place;
drop index if exists crm_companies_external;
alter table crm_companies drop constraint if exists crm_companies_naics_chk, drop constraint if exists crm_companies_zip_chk,
  drop column if exists street, drop column if exists city, drop column if exists county, drop column if exists state, drop column if exists zip,
  drop column if exists naics, drop column if exists external_id, drop column if exists list_source, drop column if exists do_not_contact, drop column if exists do_not_contact_reason;
