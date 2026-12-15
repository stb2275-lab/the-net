drop table if exists membership_comp_history;
alter table memberships drop column if exists comp_granted_at, drop column if exists comp_granted_by, drop column if exists comp_reason, drop column if exists comp_until, drop column if exists complimentary;
