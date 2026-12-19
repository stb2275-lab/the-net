drop function if exists app.sponsor_cover_membership(uuid, uuid);
drop function if exists app.sponsor_uncover_membership(uuid);
drop index if exists memberships_sponsor_agreement;
alter table memberships drop column sponsor_agreement_id;
select app.grant_runtime();
