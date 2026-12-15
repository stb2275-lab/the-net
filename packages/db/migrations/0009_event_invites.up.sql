-- Instant invites from hosting businesses to NET members, with one-tap RSVP.
insert into notification_event_defaults values ('event.invite','immediate','immediate','daily','off');

create table event_invites (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  invited_by uuid not null references users(id),
  audience text not null check (audience in ('selected','followers','industry','city','network','attendees_of_past')),
  sent_at timestamptz not null default now(),
  response text check (response in ('going','maybe','declined')),
  responded_at timestamptz,
  registration_id uuid references event_registrations(id) on delete set null,
  unique (event_id, user_id)
);
create index event_invites_user on event_invites(user_id, sent_at desc);

create table event_invite_sends (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  sent_by uuid not null references users(id),
  audience text not null,
  audience_detail jsonb not null default '{}',
  recipients int not null,
  created_at timestamptz not null default now()
);

alter table event_invites enable row level security;
create policy ei_read on event_invites for select using (user_id = app.uid() or app.event_owner(event_id) or app.has_perm('events.manage'));
create policy ei_insert on event_invites for insert with check (app.event_owner(event_id) and invited_by = app.uid());
create policy ei_update on event_invites for update using (user_id = app.uid());
alter table event_invite_sends enable row level security;
create policy eis on event_invite_sends using (app.event_owner(event_id) or app.has_perm('events.manage')) with check (app.event_owner(event_id) and sent_by = app.uid());

-- Members who invite lists are drawn from. Runs as definer so the host never reads the member roster directly; only the count comes back.
create or replace function app.invite_audience(e uuid, aud text, industry int, city text, picked uuid[]) returns setof uuid
language sql stable security definer set search_path = public as $$
  select distinct u.id from users u
  join business_members bm on bm.user_id = u.id and bm.status = 'active'
  join memberships m on m.business_id = bm.business_id and m.status in ('active','past_due','grace')
  join businesses b on b.id = bm.business_id and b.status = 'active'
  where u.status = 'active' and u.id <> app.uid()
    and not exists (select 1 from events ev where ev.id = e and bm.business_id = ev.organizer_business_id)
    and not app.blocked_between(app.uid(), u.id)
    and app.pref(u.id, 'event.invite', 'in_app') <> 'off'
    and case aud
      when 'selected' then u.id = any(picked)
      when 'followers' then exists (select 1 from follows f join events ev on ev.id = e where f.follower_id = u.id and ((f.target_type = 'business' and f.target_id = ev.organizer_business_id) or (f.target_type = 'user' and f.target_id = app.uid())))
      when 'industry' then b.primary_industry_id = industry or exists (select 1 from business_industries bi where bi.business_id = b.id and bi.industry_id = industry)
      when 'city' then b.city ilike city
      when 'attendees_of_past' then exists (select 1 from event_registrations r join events ev on ev.id = r.event_id join events cur on cur.id = e
        where r.user_id = u.id and ev.organizer_business_id = cur.organizer_business_id and r.status = 'confirmed' and ev.id <> e)
      when 'network' then true
      else false end
$$;

select app.grant_runtime();
