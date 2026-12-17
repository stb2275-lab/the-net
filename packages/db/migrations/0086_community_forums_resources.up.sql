-- RR-98 (PROMPT 15: S25-0519, S25-0520, S25-0525): each industry community has its own discussion forum and educational resources.
-- Community members start topics and reply; moderators and administrators lock topics and remove topics or replies (kept, marked removed,
-- with who and when) and add or remove resources. Community topics stay out of the general discussion list.
alter table discussions add column community_id uuid references industry_communities(id) on delete cascade,
  add column removed_at timestamptz, add column removed_by uuid references users(id);
alter table discussion_replies add column removed_at timestamptz, add column removed_by uuid references users(id);
alter table resources add column community_id uuid references industry_communities(id) on delete cascade;
create index discussions_community on discussions (community_id, last_reply_at desc) where community_id is not null;
create index resources_community on resources (community_id) where community_id is not null;

create function app.community_member(cid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select app.community_mod(cid) or (app.active_member() and exists (select 1 from industry_community_members m join industry_communities c on c.id = m.community_id
    where m.community_id = cid and m.user_id = app.uid() and c.status = 'active' and c.association_id = app.cur_assoc()));
$$;
create policy disc_i_comm on discussions as restrictive for insert with check (community_id is null or app.community_member(community_id));
create policy disc_u_mod on discussions for update using (community_id is not null and app.community_mod(community_id));
create policy dr_u_mod on discussion_replies for update using (exists (select 1 from discussions d where d.id = discussion_id and d.community_id is not null and app.community_mod(d.community_id)));
create policy res_i_comm on resources as restrictive for insert with check (community_id is null or app.community_mod(community_id));
create policy res_d_mod on resources for delete using (community_id is not null and app.community_mod(community_id));
select app.grant_runtime();
