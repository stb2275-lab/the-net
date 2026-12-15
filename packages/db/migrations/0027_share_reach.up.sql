-- F-11: a logged share carries the reach the platform shows on the post, entered by the member. Never estimated.
alter table shares add column reach int check (reach is null or reach between 0 and 1000000000), add column reach_updated_at timestamptz;
create policy shares_u on shares for update using (app.in_biz(business_id) and user_id = app.uid());
select app.grant_runtime();
