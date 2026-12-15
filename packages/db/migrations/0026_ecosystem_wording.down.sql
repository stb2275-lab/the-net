alter table association_brand_versions drop constraint if exists association_brand_versions_preset_check;
update association_brand_versions set preset = 'club' where preset = 'ecosystem';
alter table association_brand_versions alter column preset set default 'club';
alter table association_brand_versions add constraint association_brand_versions_preset_check check (preset in ('club','spotlight','custom'));
