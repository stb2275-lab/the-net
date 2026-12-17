-- B-08 Digital business card (MBP 20, C21 03): each business has a card with a revocable QR link, opt-in contact fields, services and an
-- introduction request. Every scan resolves the card against current permissions. Both parties approve a contact exchange; approved contacts are
-- saved in each business's CRM with the meeting they came from and a follow-up reminder.
create table business_cards (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null unique references businesses(id) on delete cascade,
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{24}$'),
  active boolean not null default true,
  revoked_at timestamptz,
  person_name text check (length(person_name) <= 120),
  person_title text check (length(person_title) <= 120),
  phone text check (length(phone) <= 40),
  email text check (length(email) <= 200),
  address text check (length(address) <= 300),
  -- Who sees each field: hidden, exchange (only after an approved contact exchange), members, public.
  name_level text not null default 'public' check (name_level in ('hidden','exchange','members','public')),
  phone_level text not null default 'hidden' check (phone_level in ('hidden','exchange','members','public')),
  email_level text not null default 'hidden' check (email_level in ('hidden','exchange','members','public')),
  address_level text not null default 'hidden' check (address_level in ('hidden','exchange','members','public')),
  website_level text not null default 'public' check (website_level in ('hidden','exchange','members','public')),
  show_services boolean not null default true,
  scans int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger business_cards_touch before update on business_cards for each row execute function app.touch();

create table card_exchanges (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  card_business_id uuid not null references businesses(id) on delete cascade,
  requester_business_id uuid not null references businesses(id) on delete cascade,
  requester_user_id uuid not null references users(id),
  met_at text check (length(met_at) <= 200),
  met_on date,
  note text check (length(note) <= 1000),
  status text not null default 'requested' check (status in ('requested','approved','declined','withdrawn')),
  decided_by uuid references users(id),
  decided_at timestamptz,
  saved_at timestamptz,
  created_at timestamptz not null default now(),
  check (card_business_id <> requester_business_id)
);
create unique index card_exchanges_open on card_exchanges(card_business_id, requester_business_id) where status = 'requested';
create index card_exchanges_card on card_exchanges(card_business_id, created_at desc);
create index card_exchanges_req on card_exchanges(requester_business_id, created_at desc);

alter table business_cards enable row level security;
alter table card_exchanges enable row level security;
create policy assoc_scope on business_cards as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy assoc_scope on card_exchanges as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
-- The card row holds private contact values, so only the business reads it directly. Scans go through app.card_view, which returns only permitted fields.
create policy bc_r on business_cards for select using (app.in_biz(business_id));
create policy bc_w on business_cards for all using (app.biz_manage(business_id)) with check (app.biz_manage(business_id));
create policy cx_r on card_exchanges for select using (app.in_biz(card_business_id) or app.in_biz(requester_business_id));
create policy cx_i on card_exchanges for insert with check (requester_user_id = app.uid() and app.biz_manage(requester_business_id) and status = 'requested');
create policy cx_u on card_exchanges for update using (app.biz_manage(card_business_id) or app.biz_manage(requester_business_id));

-- Resolve a card token against current permissions on every scan. viewer_biz is the scanning member's business, if any.
create or replace function app.card_view(tok text, viewer_biz uuid) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare c business_cards; b businesses; member boolean; xch boolean; lv text[]; out jsonb;
begin
  select * into c from business_cards where token = tok and (app.cur_assoc() is null or association_id = app.cur_assoc());
  if not found or not c.active then return null; end if;
  if not app.biz_listed(c.business_id) then return null; end if;
  select * into b from businesses where id = c.business_id;
  member := app.uid() is not null and app.active_member();
  if viewer_biz is not null and not app.in_biz(viewer_biz) then viewer_biz := null; end if;
  xch := viewer_biz is not null and exists (select 1 from card_exchanges x where x.status = 'approved' and ((x.card_business_id = c.business_id and x.requester_business_id = viewer_biz) or (x.requester_business_id = c.business_id and x.card_business_id = viewer_biz)));
  lv := case when xch then array['public','members','exchange'] when member then array['public','members'] else array['public'] end;
  update business_cards set scans = scans + 1 where id = c.id;
  out := jsonb_build_object('businessId', b.id, 'business', b.display_name, 'slug', b.slug, 'city', b.city, 'region', b.region, 'summary', b.summary,
    'services', case when c.show_services then b.services_text end,
    'personName', case when c.name_level = any(lv) then c.person_name end, 'personTitle', case when c.name_level = any(lv) then c.person_title end,
    'phone', case when c.phone_level = any(lv) then c.phone end, 'email', case when c.email_level = any(lv) then c.email end,
    'address', case when c.address_level = any(lv) then c.address end, 'website', case when c.website_level = any(lv) then b.website end,
    'viewer', case when xch then 'exchange' when member then 'member' else 'guest' end);
  return out;
end $$;

-- After both sides approve, save each side as a CRM contact of the other, with the meeting and a follow-up task. Runs once per exchange.
create or replace function app.save_card_exchange(x uuid) returns void language plpgsql volatile security definer set search_path = public as $$
declare e card_exchanges; ca business_cards; cb business_cards; ba businesses; bb businesses; u users; cid uuid; origin text;
begin
  select * into e from card_exchanges where id = x for update;
  if not found or e.status <> 'approved' or e.saved_at is not null then return; end if;
  if not (app.biz_manage(e.card_business_id) or app.biz_manage(e.requester_business_id)) then raise exception 'not allowed'; end if;
  select * into ba from businesses where id = e.card_business_id; select * into bb from businesses where id = e.requester_business_id;
  select * into ca from business_cards where business_id = e.card_business_id;
  select * into cb from business_cards where business_id = e.requester_business_id;
  select * into u from users where id = e.requester_user_id;
  origin := 'Card exchange' || coalesce(': ' || e.met_at, '') || coalesce(' on ' || to_char(e.met_on, 'YYYY-MM-DD'), '');
  -- The card owner's details go to the requester's CRM: fields shared with members or on exchange.
  insert into crm_contacts(business_id, first_name, title, email, phone, source, source_detail, linked_business_id, created_by)
    values (e.requester_business_id, coalesce(case when ca.name_level <> 'hidden' then ca.person_name end, ba.display_name), case when ca.name_level <> 'hidden' then ca.person_title end,
      case when ca.email_level <> 'hidden' then ca.email end, case when ca.phone_level <> 'hidden' then ca.phone end, 'qr', origin || ' with ' || ba.display_name, ba.id, e.requester_user_id) returning id into cid;
  insert into crm_tasks(business_id, contact_id, title, due_at, assigned_to, origin, dedupe_key, created_by)
    values (e.requester_business_id, cid, 'Follow up with ' || ba.display_name || ' after the card exchange', now() + interval '3 days', e.requester_user_id, 'card_exchange', 'cx:' || e.id || ':r', e.requester_user_id);
  -- The requester's details go to the card owner's CRM: the requester's own card fields when it has one, else the requesting person's name and sign-in email.
  insert into crm_contacts(business_id, first_name, title, email, phone, source, source_detail, linked_business_id, linked_user_id, created_by)
    values (e.card_business_id, coalesce(case when cb.name_level <> 'hidden' then cb.person_name end, u.display_name), case when cb.name_level <> 'hidden' then cb.person_title end,
      case when cb.id is null then u.email::text when cb.email_level <> 'hidden' then cb.email end, case when cb.phone_level <> 'hidden' then cb.phone end,
      'qr', origin || ' with ' || bb.display_name, bb.id, e.requester_user_id, e.decided_by) returning id into cid;
  insert into crm_tasks(business_id, contact_id, title, due_at, assigned_to, origin, dedupe_key, created_by)
    values (e.card_business_id, cid, 'Follow up with ' || bb.display_name || ' after the card exchange', now() + interval '3 days', e.decided_by, 'card_exchange', 'cx:' || e.id || ':c', e.decided_by);
  update card_exchanges set saved_at = now() where id = x;
end $$;

insert into notification_event_defaults(event_key, in_app, push, email, sms) values
  ('card.exchange_requested', 'immediate', 'off', 'off', 'off'),
  ('card.exchange_approved', 'immediate', 'off', 'off', 'off')
on conflict do nothing;
select app.grant_runtime();
