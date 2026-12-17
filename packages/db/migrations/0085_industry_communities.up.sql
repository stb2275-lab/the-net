-- RR-97 (PROMPT 15, S25-0509, 0510, 0512 to 0516, 0521 to 0523, 0525): industry communities. Administrators with communities.manage create as many
-- as they need, each covering one or more catalog industries, and name moderators and sponsors. Active members join one or many; joining also
-- joins the community's group messaging room. The community page gathers the feed, directory, events and opportunities of its industries.
create table industry_communities (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 3 and 80),
  name text not null check (length(name) between 3 and 120),
  description text check (length(description) <= 2000),
  status text not null default 'active' check (status in ('active', 'archived')),
  room_id uuid references collab_rooms(id) on delete set null,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (association_id, slug)
);
create table industry_community_industries (
  community_id uuid not null references industry_communities(id) on delete cascade,
  industry_id int not null references industries(id),
  primary key (community_id, industry_id)
);
create table industry_community_moderators (
  community_id uuid not null references industry_communities(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  added_by uuid not null references users(id),
  added_at timestamptz not null default now(),
  primary key (community_id, user_id)
);
create table industry_community_members (
  community_id uuid not null references industry_communities(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (community_id, user_id)
);
create table industry_community_sponsors (
  community_id uuid not null references industry_communities(id) on delete cascade,
  business_id uuid not null references businesses(id) on delete cascade,
  added_by uuid not null references users(id),
  added_at timestamptz not null default now(),
  primary key (community_id, business_id)
);
create index icm_user on industry_community_members (user_id);
create index ici_industry on industry_community_industries (industry_id);

create function app.community_visible(cid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from industry_communities c where c.id = cid and c.association_id = app.cur_assoc()
    and ((c.status = 'active' and app.active_member()) or app.has_perm('communities.manage')));
$$;
create function app.community_mod(cid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select app.has_perm('communities.manage') or exists (select 1 from industry_community_moderators m join industry_communities c on c.id = m.community_id
    where m.community_id = cid and m.user_id = app.uid() and c.association_id = app.cur_assoc() and app.active_member());
$$;

alter table industry_communities enable row level security;
alter table industry_community_industries enable row level security;
alter table industry_community_moderators enable row level security;
alter table industry_community_members enable row level security;
alter table industry_community_sponsors enable row level security;
create policy ic_r on industry_communities for select using (association_id = app.cur_assoc() and ((status = 'active' and app.active_member()) or app.has_perm('communities.manage')));
create policy ic_w on industry_communities for all using (association_id = app.cur_assoc() and app.has_perm('communities.manage'))
  with check (association_id = app.cur_assoc() and app.has_perm('communities.manage'));
create policy ici_r on industry_community_industries for select using (app.community_visible(community_id));
create policy ici_w on industry_community_industries for all using (app.has_perm('communities.manage') and app.community_visible(community_id))
  with check (app.has_perm('communities.manage') and app.community_visible(community_id));
create policy icmo_r on industry_community_moderators for select using (app.community_visible(community_id));
create policy icmo_w on industry_community_moderators for all using (app.has_perm('communities.manage') and app.community_visible(community_id))
  with check (app.has_perm('communities.manage') and app.community_visible(community_id) and added_by = app.uid());
create policy icme_r on industry_community_members for select using (app.community_visible(community_id));
create policy icme_d on industry_community_members for delete using (user_id = app.uid() or app.community_mod(community_id));
create policy ics_r on industry_community_sponsors for select using (app.community_visible(community_id));
create policy ics_w on industry_community_sponsors for all using (app.has_perm('communities.manage') and app.community_visible(community_id))
  with check (app.has_perm('communities.manage') and app.community_visible(community_id) and added_by = app.uid());

-- Joining: an active member joins an active community and its messaging room in one step.
create function app.community_join(cid uuid) returns boolean language plpgsql security definer set search_path = public as $$
declare c industry_communities; biz uuid;
begin
  if not app.active_member() then return false; end if;
  select * into c from industry_communities where id = cid and association_id = app.cur_assoc() and status = 'active';
  if c.id is null then return false; end if;
  insert into industry_community_members (community_id, user_id) values (cid, app.uid()) on conflict do nothing;
  if c.room_id is not null then
    select bm.business_id into biz from business_members bm where bm.user_id = app.uid() and bm.status = 'active' order by bm.added_at limit 1;
    insert into collab_room_members (room_id, user_id, business_id) values (c.room_id, app.uid(), biz) on conflict do nothing;
  end if;
  return true;
end $$;
create function app.community_leave(cid uuid) returns boolean language plpgsql security definer set search_path = public as $$
declare rid uuid;
begin
  select room_id into rid from industry_communities where id = cid and association_id = app.cur_assoc();
  delete from industry_community_members where community_id = cid and user_id = app.uid();
  if rid is not null then delete from collab_room_members where room_id = rid and user_id = app.uid() and role <> 'host'; end if;
  return found;
end $$;
select app.grant_runtime();
-- An administrator naming a moderator also makes them a member; a moderator can remove a member (and from the messaging room).
create function app.community_join_for(cid uuid, u uuid) returns void language plpgsql security definer set search_path = public as $$
declare rid uuid;
begin
  if not app.has_perm('communities.manage') then return; end if;
  select room_id into rid from industry_communities where id = cid and association_id = app.cur_assoc();
  insert into industry_community_members (community_id, user_id) values (cid, u) on conflict do nothing;
  if rid is not null then insert into collab_room_members (room_id, user_id) values (rid, u) on conflict do nothing; end if;
end $$;
create function app.community_remove(cid uuid, u uuid) returns void language plpgsql security definer set search_path = public as $$
declare rid uuid;
begin
  if not app.community_mod(cid) then return; end if;
  select room_id into rid from industry_communities where id = cid and association_id = app.cur_assoc();
  delete from industry_community_members where community_id = cid and user_id = u;
  if rid is not null then delete from collab_room_members where room_id = rid and user_id = u and role <> 'host'; end if;
end $$;
select app.grant_runtime();
