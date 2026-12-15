drop policy if exists shares_u on shares;
alter table shares drop column if exists reach, drop column if exists reach_updated_at;
