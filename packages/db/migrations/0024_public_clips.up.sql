-- Latest member clips on the public home page. A clip shows publicly only after the featured business
-- has approved it and separately chosen to show it on the public site.
alter table library_items add column public_at timestamptz;
alter table library_items add constraint library_public_needs_approval check (public_at is null or (approved_at is not null and kind = 'clip'));
create policy li_public on library_items for select using (public_at is not null and approved_at is not null and kind = 'clip' and app.biz_listed(business_id));
select app.grant_runtime();
