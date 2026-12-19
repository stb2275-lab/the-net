drop function app.review_spotlight_editorial(uuid, integer, boolean);
drop trigger spotlight_editorial_change on spotlight_features;
drop function app.spotlight_editorial_change();
alter table spotlight_features drop constraint editorial_approval_consistent;
alter table spotlight_features drop column legacy_release, drop column editorial_approved_by, drop column editorial_approved_at, drop column editorial_approved_revision, drop column editorial_revision;
drop function app.spotlight_release_has_consent(uuid, uuid, timestamptz);
select app.grant_runtime();
