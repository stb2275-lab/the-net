-- THE NET is a business network ecosystem. The founding brand preset key changes from club to ecosystem.
alter table association_brand_versions drop constraint if exists association_brand_versions_preset_check;
update association_brand_versions set preset = 'ecosystem' where preset = 'club';
alter table association_brand_versions alter column preset set default 'ecosystem';
alter table association_brand_versions add constraint association_brand_versions_preset_check check (preset in ('ecosystem','spotlight','custom'));
select app.grant_runtime();
