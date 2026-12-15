delete from industries where parent_id is not null and not exists (select 1 from business_industries bi where bi.industry_id = industries.id);
delete from industries where parent_id is null and not exists (select 1 from business_industries bi where bi.industry_id = industries.id) and not exists (select 1 from industries c where c.parent_id = industries.id);
