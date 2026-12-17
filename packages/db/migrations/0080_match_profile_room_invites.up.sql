-- RR-87 (S25-0233, S25-0236, S25-0237, S25-0258), matched with the member app.
-- Availability for the matchmaker filter (business size and referral preferences already exist from 0001; the free-text availability column stays as it was).
alter table businesses add column availability_status text check (availability_status in ('open', 'limited', 'closed'));

-- Invite to collaborate: the host of a collaboration room invites a member business; anyone on that business's team can accept, and joins the room.
create table collab_room_invites (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  room_id uuid not null references collab_rooms(id) on delete cascade,
  room_name text not null,
  business_id uuid not null references businesses(id) on delete cascade,
  invited_by uuid not null references users(id),
  from_business_id uuid references businesses(id) on delete set null,
  note text check (length(note) <= 500),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  accepted_by uuid references users(id),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  unique (room_id, business_id)
);
alter table collab_room_invites enable row level security;
create policy cri_r on collab_room_invites for select using (association_id = app.cur_assoc() and (app.room_member(room_id) or app.in_biz(business_id)));

create function app.room_invite(rid uuid, biz uuid, from_biz uuid, msg text)
returns uuid language plpgsql security definer set search_path = public as $$
declare rname text; iid uuid;
begin
  if not app.active_member() then return null; end if;
  if not exists (select 1 from collab_room_members where room_id = rid and user_id = app.uid() and role = 'host') then return null; end if;
  select name into rname from collab_rooms where id = rid and status = 'active' and association_id = app.cur_assoc();
  if rname is null or not app.biz_in_assoc(biz) or not app.biz_listed(biz) then return null; end if;
  if from_biz is not null and not app.in_biz(from_biz) then from_biz := null; end if;
  insert into collab_room_invites (room_id, room_name, business_id, invited_by, from_business_id, note)
    values (rid, rname, biz, app.uid(), from_biz, nullif(trim(msg), ''))
    on conflict (room_id, business_id) do update set status = case when collab_room_invites.status = 'accepted' then 'accepted' else 'pending' end,
      invited_by = excluded.invited_by, note = excluded.note, created_at = case when collab_room_invites.status = 'accepted' then collab_room_invites.created_at else now() end, responded_at = case when collab_room_invites.status = 'accepted' then collab_room_invites.responded_at else null end
    returning id into iid;
  return iid;
end $$;

create function app.room_invite_answer(iid uuid, yes boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare v collab_room_invites;
begin
  select * into v from collab_room_invites where id = iid and association_id = app.cur_assoc();
  if v.id is null or v.status <> 'pending' or not app.in_biz(v.business_id) or not app.active_member() then return null; end if;
  update collab_room_invites set status = case when yes then 'accepted' else 'declined' end, accepted_by = case when yes then app.uid() end, responded_at = now() where id = iid;
  if yes then insert into collab_room_members (room_id, user_id, business_id) values (v.room_id, app.uid(), v.business_id) on conflict do nothing; end if;
  return v.room_id;
end $$;
insert into notification_event_defaults values ('room.invite', 'immediate', 'off', 'immediate', 'off') on conflict do nothing;
select app.grant_runtime();
