-- Business events, registration, tickets, waitlists, QR check-in, surveys and media (Prompt 08).
create table events (
  id uuid primary key default gen_random_uuid(),
  organizer_business_id uuid not null references businesses(id) on delete cascade,
  created_by uuid not null references users(id),
  kind text not null check (kind in ('networking','grand_opening','product_launch','seminar','workshop','webinar','training','conference',
    'trade_show','community','member_appreciation','virtual_meeting','industry')),
  title text not null check (length(title) between 3 and 160),
  description text not null default '' check (length(description) <= 8000),
  cover_asset_id uuid references media_assets(id) on delete set null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  time_zone text not null,
  venue_name text, address text,
  virtual_url text check (virtual_url is null or virtual_url ~ '^https://'),
  capacity int check (capacity > 0),
  registration_deadline timestamptz,
  guest_eligibility text not null default 'members_and_guests' check (guest_eligibility in ('members_only','members_and_guests','public')),
  cancellation_policy text not null default '',
  refund_policy text not null default '',
  agenda jsonb not null default '[]',
  speakers jsonb not null default '[]',
  sponsors_text text,
  accessibility text,
  industry_id int references industries(id),
  visibility text not null default 'members' check (visibility in ('public','members')),
  status text not null default 'draft' check (status in ('draft','pending_approval','published','suspended','canceled','completed')),
  recurrence_rule text check (recurrence_rule is null or recurrence_rule ~ '^FREQ=(DAILY|WEEKLY|MONTHLY);'),
  series_id uuid,
  post_id uuid references posts(id) on delete set null,
  approved_by uuid references users(id),
  approved_at timestamptz,
  canceled_reason text,
  reminder_offsets_minutes int[] not null default '{1440,60}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (registration_deadline is null or registration_deadline <= ends_at),
  check (kind not in ('webinar','virtual_meeting') or virtual_url is not null)
);
create index events_upcoming on events(starts_at) where status = 'published';
create index events_series on events(series_id);
create trigger events_touch before update on events for each row execute function app.touch();
alter table posts add constraint posts_event_fk foreign key (event_id) references events(id) on delete set null;

create table ticket_types (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  price_cents int not null default 0 check (price_cents >= 0),
  currency text not null default 'usd',
  quantity int check (quantity > 0),
  members_only boolean not null default false,
  sales_start timestamptz, sales_end timestamptz,
  sort int not null default 0
);

create table event_registrations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  ticket_type_id uuid references ticket_types(id),
  user_id uuid references users(id),
  guest_name text, guest_email citext,
  status text not null check (status in ('pending_payment','confirmed','waitlisted','canceled','refunded')),
  quantity int not null default 1 check (quantity between 1 and 10),
  qr_token_hash text unique,
  checked_in_at timestamptz,
  checked_in_by uuid references users(id),
  followup_consent boolean not null default false,
  consent_record_id bigint references consent_records(id),
  order_id uuid,
  waitlist_position int,
  idempotency_key text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (user_id is not null or (guest_name is not null and guest_email is not null))
);
create unique index one_active_registration on event_registrations(event_id, user_id) where user_id is not null and status in ('pending_payment','confirmed','waitlisted');
create unique index one_active_guest_registration on event_registrations(event_id, guest_email) where guest_email is not null and status in ('pending_payment','confirmed','waitlisted');
create index registrations_event on event_registrations(event_id, status);
create trigger registrations_touch before update on event_registrations for each row execute function app.touch();

create or replace function app.event_owner(e uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from events where id = e and (app.in_biz(organizer_business_id) or created_by = app.uid())) $$;

-- Seat counts and waitlist positions must be exact for every registrant, but registrants can only read
-- their own registration rows. These definer helpers return counts only, never other people's rows.
create or replace function app.event_seats_used(e uuid) returns integer language sql stable security definer set search_path = public as $$
  select coalesce(sum(quantity),0)::int from event_registrations where event_id = e and status in ('confirmed','pending_payment') $$;
create or replace function app.ticket_seats_used(tt uuid) returns integer language sql stable security definer set search_path = public as $$
  select coalesce(sum(quantity),0)::int from event_registrations where ticket_type_id = tt and status in ('confirmed','pending_payment') $$;
create or replace function app.event_waitlist_count(e uuid) returns integer language sql stable security definer set search_path = public as $$
  select count(*)::int from event_registrations where event_id = e and status = 'waitlisted' $$;
-- The host sees an attendee's email only when that attendee consented to follow-up for this event.
create or replace function app.attendee_email(reg uuid) returns text language sql stable security definer set search_path = public as $$
  select case when r.followup_consent and app.event_owner(r.event_id) then coalesce(u.email::text, r.guest_email::text) end
  from event_registrations r left join users u on u.id = r.user_id where r.id = reg $$;

-- Waitlist promotion runs when anyone cancels, so it cannot depend on what the canceling member may read.
-- Oldest waitlisted registration first; a paid ticket moves to pending_payment, a free one to confirmed.
create or replace function app.promote_waitlist(e uuid) returns table(registration_id uuid, user_id uuid, new_status text)
language plpgsql security definer set search_path = public as $$
declare cap int; free int; r record; price int;
begin
  perform pg_advisory_xact_lock(hashtextextended(e::text, 7274));
  select capacity into cap from events where id = e;
  if cap is null then return; end if;
  free := cap - app.event_seats_used(e);
  for r in select x.id, x.user_id, x.quantity, x.ticket_type_id from event_registrations x where x.event_id = e and x.status = 'waitlisted' order by x.created_at loop
    exit when r.quantity > free;
    select price_cents into price from ticket_types where id = r.ticket_type_id;
    update event_registrations set status = case when price > 0 then 'pending_payment' else 'confirmed' end, waitlist_position = null where id = r.id;
    free := free - r.quantity;
    registration_id := r.id; user_id := r.user_id; new_status := case when price > 0 then 'pending_payment' else 'confirmed' end;
    return next;
  end loop;
end $$;

create table event_surveys (
  event_id uuid primary key references events(id) on delete cascade,
  questions jsonb not null,
  opens_at timestamptz not null default now()
);
create table event_survey_responses (
  event_id uuid not null references events(id) on delete cascade,
  registration_id uuid not null references event_registrations(id) on delete cascade,
  answers jsonb not null,
  submitted_at timestamptz not null default now(),
  primary key (event_id, registration_id)
);
create table event_media (
  event_id uuid not null references events(id) on delete cascade,
  asset_id uuid not null references media_assets(id) on delete cascade,
  kind text not null check (kind in ('photo','video','recording')),
  sort int not null default 0,
  primary key (event_id, asset_id)
);
create table calendar_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  provider text not null check (provider in ('google','microsoft')),
  account_email text,
  access_token_enc text not null,
  refresh_token_enc text,
  expires_at timestamptz,
  scopes text[] not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique (user_id, provider)
);
create table calendar_event_links (
  registration_id uuid not null references event_registrations(id) on delete cascade,
  connection_id uuid not null references calendar_connections(id) on delete cascade,
  external_event_id text not null,
  synced_at timestamptz not null default now(),
  primary key (registration_id, connection_id)
);

alter table events enable row level security;
create policy ev_read on events for select using (
  created_by = app.uid() or app.in_biz(organizer_business_id) or app.has_perm('events.manage') or
  (status in ('published','canceled','completed') and (visibility = 'public' or app.active_member())));
create policy ev_insert on events for insert with check (created_by = app.uid() and app.in_biz(organizer_business_id) and app.active_member());
create policy ev_update on events for update using (created_by = app.uid() or app.in_biz(organizer_business_id) or app.has_perm('events.manage'));

alter table ticket_types enable row level security;
create policy tt_read on ticket_types for select using (exists (select 1 from events e where e.id = event_id));
create policy tt_write on ticket_types for all using (app.event_owner(event_id)) with check (app.event_owner(event_id));

alter table event_registrations enable row level security;
create policy er_read on event_registrations for select using (user_id = app.uid() or app.event_owner(event_id) or app.has_perm('events.manage'));
create policy er_insert on event_registrations for insert with check (user_id = app.uid() or (user_id is null and app.uid() is null));
create policy er_update on event_registrations for update using (user_id = app.uid() or app.event_owner(event_id) or app.has_perm('events.manage'));

alter table event_surveys enable row level security;
create policy es_read on event_surveys for select using (exists (select 1 from events e where e.id = event_id));
create policy es_write on event_surveys for all using (app.event_owner(event_id)) with check (app.event_owner(event_id));
alter table event_survey_responses enable row level security;
create policy esr_insert on event_survey_responses for insert with check (exists (select 1 from event_registrations r where r.id = registration_id and r.user_id = app.uid()));
create policy esr_read on event_survey_responses for select using (app.event_owner(event_id) or exists (select 1 from event_registrations r where r.id = registration_id and r.user_id = app.uid()));
alter table event_media enable row level security;
create policy em_read on event_media for select using (exists (select 1 from events e where e.id = event_id));
create policy em_write on event_media for all using (app.event_owner(event_id)) with check (app.event_owner(event_id));
alter table calendar_connections enable row level security;
create policy cc on calendar_connections using (user_id = app.uid()) with check (user_id = app.uid());
alter table calendar_event_links enable row level security;
create policy cel on calendar_event_links using (exists (select 1 from calendar_connections c where c.id = connection_id and c.user_id = app.uid()))
  with check (exists (select 1 from calendar_connections c where c.id = connection_id and c.user_id = app.uid()));

-- Keeps an event's social post in step with the event, whoever changed the event (host, co-host or administrator).
create or replace function app.sync_event_post(eid uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare e record; b record; txt text; pid uuid;
begin
  select * into e from events where id = eid;
  if not found then return null; end if;
  txt := e.title || E'\n' || to_char(e.starts_at at time zone e.time_zone, 'FMDay, FMMonth FMDD, FMHH12:MI AM') || ' (' || e.time_zone || ')'
    || coalesce(' · ' || e.venue_name, '') || E'\n\n' || left(e.description, 600);
  pid := e.post_id;
  if e.status = 'published' then
    if pid is null then
      select primary_industry_id, city into b from businesses where id = e.organizer_business_id;
      insert into posts(author_user_id, business_id, kind, body, visibility, status, published_at, event_id, industry_id, city)
        values (e.created_by, e.organizer_business_id, 'event', txt, e.visibility, 'published', now(), e.id, coalesce(e.industry_id, b.primary_industry_id), b.city) returning id into pid;
      update events set post_id = pid where id = e.id;
      if e.cover_asset_id is not null then insert into post_media(post_id, asset_id) values (pid, e.cover_asset_id) on conflict do nothing; end if;
    else
      update posts set body = txt, visibility = e.visibility, status = 'published', removed_reason = null, edited_at = now() where id = pid and status <> 'deleted';
    end if;
  elsif pid is not null and e.status = 'canceled' then
    update posts set body = 'Canceled: ' || txt, edited_at = now() where id = pid;
  elsif pid is not null then
    update posts set status = 'removed', removed_reason = 'Event ' || replace(e.status, '_', ' ') where id = pid and status = 'published';
  end if;
  return pid;
end $$;

select app.grant_runtime();
