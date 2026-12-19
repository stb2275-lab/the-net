-- A policy position is published only after a second administrator approves it.
-- Track who last wrote the position text so the writer cannot approve it.
alter table policy_items add column position_drafted_by uuid references users(id);
update policy_items set position_drafted_by = created_by where position is not null and position_drafted_by is null;
select app.grant_runtime();
