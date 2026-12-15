-- Private business CRM (Master Build Prompts 36), referrals with the eleven stages (Economic Impact Engine prompt 04,
-- Master Build Prompts 08) and Bring Three Businesses (Master Build Prompts 34).
--
-- Each business's CRM is private to that business. Network administrators cannot read it; the only way in is a
-- time-limited, reasoned break-glass grant (app.admin_granted). A directory listing is never permission to import
-- another business's contacts.

alter table business_members drop constraint business_members_role_check;
alter table business_members add constraint business_members_role_check check (role in ('owner','manager','sales_rep','assistant','finance'));

-- CRM access by business role. Sales representatives work the records assigned to them or left unassigned.
create or replace function app.crm_read(b uuid, owner_id uuid) returns boolean language sql stable security definer set search_path = public as $$
  select app.admin_granted(b) or case app.biz_role(b)
    when 'owner' then true when 'manager' then true when 'finance' then true when 'assistant' then true
    when 'sales_rep' then owner_id is null or owner_id = app.uid() else false end $$;
create or replace function app.crm_write(b uuid, owner_id uuid) returns boolean language sql stable security definer set search_path = public as $$
  select case app.biz_role(b) when 'owner' then true when 'manager' then true
    when 'sales_rep' then owner_id is null or owner_id = app.uid() else false end $$;

create table crm_companies (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  name text not null check (length(name) between 1 and 200),
  domain citext,
  industry_id int references industries(id),
  phone text, website text, address text,
  linked_business_id uuid references businesses(id) on delete set null,
  owner_user_id uuid references users(id),
  tags text[] not null default '{}',
  custom jsonb not null default '{}',
  archived_at timestamptz,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index crm_companies_biz on crm_companies(business_id) where archived_at is null;
create trigger crm_companies_touch before update on crm_companies for each row execute function app.touch();

create table crm_contacts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  company_id uuid references crm_companies(id) on delete set null,
  first_name text, last_name text,
  email citext, phone text, title text,
  source text not null default 'manual' check (source in ('manual','import','referral','event','directory','storefront','spotlight','social','qr','matchmaker',
    'email_campaign','website','bring_three','bid','grant','sponsor','other')),
  source_detail text,
  owner_user_id uuid references users(id),
  tags text[] not null default '{}',
  custom jsonb not null default '{}',
  -- Communication permissions; marketing sends also need a consent record (CAN-SPAM, TCPA).
  email_ok boolean not null default false,
  sms_ok boolean not null default false,
  do_not_contact boolean not null default false,
  linked_user_id uuid references users(id) on delete set null,
  linked_business_id uuid references businesses(id) on delete set null,
  merged_into uuid references crm_contacts(id),
  archived_at timestamptz,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (coalesce(first_name, last_name, email::text, phone) is not null)
);
create index crm_contacts_biz on crm_contacts(business_id) where archived_at is null and merged_into is null;
create index crm_contacts_email on crm_contacts(business_id, email) where email is not null;
create index crm_contacts_phone on crm_contacts(business_id, phone) where phone is not null;
create trigger crm_contacts_touch before update on crm_contacts for each row execute function app.touch();

-- Reversible merges keep a snapshot of the merged record and everything that was moved.
create table crm_contact_merges (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  survivor_id uuid not null references crm_contacts(id),
  merged_id uuid not null references crm_contacts(id),
  snapshot jsonb not null,
  moved jsonb not null,
  merged_by uuid not null references users(id),
  merged_at timestamptz not null default now(),
  undone_at timestamptz,
  undone_by uuid references users(id)
);

create table crm_pipelines (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  kind text not null check (kind in ('prospecting','membership','sales','bids','grants','renewals','custom')),
  name text not null check (length(name) between 1 and 80),
  -- [{key, name, probability, terminal: 'won'|'lost'|null}]
  stages jsonb not null,
  archived_at timestamptz,
  created_at timestamptz not null default now()
);

create table crm_opportunities (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  pipeline_id uuid not null references crm_pipelines(id),
  stage_key text not null,
  name text not null check (length(name) between 1 and 200),
  contact_id uuid references crm_contacts(id) on delete set null,
  company_id uuid references crm_companies(id) on delete set null,
  -- Estimated deal value. Never revenue: collected money lives in the Economic Impact Engine ledger.
  value_cents bigint check (value_cents is null or value_cents >= 0),
  currency text not null default 'usd',
  probability int check (probability between 0 and 100),
  expected_close date,
  owner_user_id uuid references users(id),
  status text not null default 'open' check (status in ('open','won','lost')),
  loss_reason text,
  source text,
  referral_id uuid,
  next_task_id uuid,
  won_at timestamptz, lost_at timestamptz,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'lost' or loss_reason is not null)
);
create index crm_opps_biz on crm_opportunities(business_id, status);
create trigger crm_opps_touch before update on crm_opportunities for each row execute function app.touch();

create table crm_activities (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  contact_id uuid references crm_contacts(id) on delete cascade,
  company_id uuid references crm_companies(id) on delete cascade,
  opportunity_id uuid references crm_opportunities(id) on delete cascade,
  kind text not null check (kind in ('note','call','meeting','email','sms','social','event','referral','quote','file','stage_change','assignment','import','merge')),
  body text check (length(body) <= 10000),
  occurred_at timestamptz not null default now(),
  actor_user_id uuid references users(id),
  owner_user_id uuid references users(id),
  created_at timestamptz not null default now()
);
create index crm_activities_contact on crm_activities(contact_id, occurred_at desc);

create table crm_tasks (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  contact_id uuid references crm_contacts(id) on delete cascade,
  opportunity_id uuid references crm_opportunities(id) on delete cascade,
  title text not null check (length(title) between 1 and 300),
  due_at timestamptz,
  assigned_to uuid references users(id),
  status text not null default 'open' check (status in ('open','done','canceled')),
  origin text not null default 'manual',
  dedupe_key text unique,
  completed_at timestamptz,
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);
create index crm_tasks_open on crm_tasks(business_id, assigned_to, due_at) where status = 'open';

-- Campaigns and tracked links. A tracked link resolves only to the destination approved for that campaign.
create table crm_campaigns (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  channel text not null check (channel in ('facebook','instagram','linkedin','tiktok','youtube','x','threads','pinterest','snapchat','whatsapp','google_business','email','sms','event','qr','website','other')),
  destination_url text not null check (destination_url ~ '^https://'),
  utm_source text not null, utm_medium text not null, utm_campaign text not null,
  starts_on date, ends_on date,
  status text not null default 'active' check (status in ('draft','active','ended')),
  created_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
create table tracked_links (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Za-z0-9_-]{6,24}$'),
  business_id uuid references businesses(id) on delete cascade,
  campaign_id uuid references crm_campaigns(id) on delete cascade,
  target_type text, target_id text,
  destination_url text not null check (destination_url ~ '^https://'),
  disabled_at timestamptz,
  created_at timestamptz not null default now()
);
-- Click records keep only what counting needs: no IP address, a daily salted visitor hash for duplicate filtering.
create table link_clicks (
  id bigserial primary key,
  link_id uuid not null references tracked_links(id) on delete cascade,
  at timestamptz not null default now(),
  visitor_day_hash text not null,
  is_bot boolean not null default false,
  referrer_host text
);
create index link_clicks_link on link_clicks(link_id, at);

-- ---------------------------------------------------------------- referrals
create sequence referral_no_seq;
create table referrals (
  id uuid primary key default gen_random_uuid(),
  referral_no text not null unique default ('REF-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('referral_no_seq')::text, 6, '0')),
  association_id uuid not null default app.cur_assoc() references associations(id),
  referring_business_id uuid not null references businesses(id),
  referring_user_id uuid not null references users(id),
  receiving_business_id uuid not null references businesses(id),
  -- The prospect's identity is encrypted by the API and shown to the receiver only after acceptance, and only when the
  -- referrer recorded the prospect's permission to share it.
  prospect_label text not null check (length(prospect_label) between 1 and 160),
  prospect_contact_enc text,
  prospect_permission boolean not null default false,
  prospect_permission_note text,
  summary text not null check (length(summary) between 5 and 2000),
  source text not null default 'direct' check (source in ('direct','directory','request','event','matchmaker','social','spotlight','storefront','qr','email_campaign','introduction','bid','grant','website','sponsor')),
  source_ref text,
  industry_id int references industries(id),
  requested_service text check (length(requested_service) <= 300),
  estimated_value_cents bigint check (estimated_value_cents is null or estimated_value_cents >= 0),
  currency text not null default 'usd',
  stage text not null default 'submitted' check (stage in ('submitted','accepted','contact_established','opportunity_qualified','meeting_scheduled',
    'proposal_submitted','contract_executed','payment_received','completed','declined','lost','withdrawn')),
  stage_changed_at timestamptz not null default now(),
  follow_up_date date,
  decline_reason text,
  receiver_crm_contact_id uuid references crm_contacts(id) on delete set null,
  receiver_opportunity_id uuid references crm_opportunities(id) on delete set null,
  confidential boolean not null default false,
  dedupe_key text not null unique,
  created_at timestamptz not null default now(),
  check (referring_business_id <> receiving_business_id)
);
create index referrals_referring on referrals(referring_business_id, created_at desc);
create index referrals_receiving on referrals(receiving_business_id, created_at desc);
create trigger referrals_assoc before insert on referrals for each row execute function app.inherit_assoc();
create trigger referrals_assoc_frozen before update on referrals for each row execute function app.freeze_assoc();
alter table crm_opportunities add constraint crm_opps_referral_fk foreign key (referral_id) references referrals(id) on delete set null;

create table referral_events (
  id bigserial primary key,
  referral_id uuid not null references referrals(id) on delete cascade,
  actor_user_id uuid references users(id),
  from_stage text, to_stage text not null,
  note text check (length(note) <= 2000),
  at timestamptz not null default now()
);
create trigger referral_events_append_only before update or delete on referral_events for each row execute function app.append_only();

create or replace function app.referral_party(r uuid) returns text language sql stable security definer set search_path = public as $$
  select case when app.in_biz(x.referring_business_id) then 'referrer' when app.in_biz(x.receiving_business_id) then 'receiver' else null end
  from referrals x where x.id = r $$;

-- Owners and managers of a business, for notifying the other side of a referral without reading its team list.
create or replace function app.biz_leads(b uuid) returns setof uuid language sql stable security definer set search_path = public as $$
  select user_id from business_members where business_id = b and status = 'active' and role in ('owner','manager') $$;

-- ---------------------------------------------------------------- Bring Three Businesses
create table bring_three_invites (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  sponsor_business_id uuid not null references businesses(id) on delete cascade,
  sponsor_user_id uuid not null references users(id),
  business_name text not null check (length(business_name) between 1 and 200),
  contact_name text, contact_email citext, contact_phone text,
  preferred_channel text not null default 'email' check (preferred_channel in ('email','sms','in_person','phone')),
  industry_id int references industries(id),
  relationship text check (length(relationship) <= 200),
  next_step text check (length(next_step) <= 300),
  message text check (length(message) <= 2000),
  crm_contact_id uuid references crm_contacts(id) on delete set null,
  normalized_domain text,
  status text not null default 'draft' check (status in ('draft','invited','delivered','interested','applied','approved','commitment_accepted',
    'first_payment_settled','active','declined','expired','invalid','replaced')),
  needs_review text,
  token_hash text unique,
  token_expires_at timestamptz,
  sent_at timestamptz,
  credited_business_id uuid references businesses(id),
  replaced_by uuid references bring_three_invites(id),
  last_activity_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index b3_sponsor on bring_three_invites(sponsor_business_id, created_at);
create trigger b3_assoc before insert on bring_three_invites for each row execute function app.inherit_assoc();
create trigger b3_assoc_frozen before update on bring_three_invites for each row execute function app.freeze_assoc();
-- One sponsor is credited per approved business.
create unique index b3_one_credit on bring_three_invites(credited_business_id) where credited_business_id is not null and status not in ('replaced','declined','expired','invalid');

create table bring_three_events (
  id bigserial primary key,
  invite_id uuid not null references bring_three_invites(id) on delete cascade,
  status text not null,
  note text,
  at timestamptz not null default now()
);
create trigger b3_events_append_only before update or delete on bring_three_events for each row execute function app.append_only();

-- ---------------------------------------------------------------- row level security
do $$
declare t text;
begin
  foreach t in array array['crm_companies','crm_contacts'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy crm_r on %I for select using (app.crm_read(business_id, owner_user_id))', t);
    execute format('create policy crm_i on %I for insert with check (app.crm_write(business_id, owner_user_id) and app.biz_in_assoc(business_id))', t);
    execute format('create policy crm_u on %I for update using (app.crm_write(business_id, owner_user_id))', t);
    execute format('create policy crm_d on %I for delete using (app.biz_role(business_id) in (''owner'',''manager''))', t);
  end loop;
end $$;
alter table crm_opportunities enable row level security;
create policy opp_r on crm_opportunities for select using (app.crm_read(business_id, owner_user_id));
create policy opp_i on crm_opportunities for insert with check (app.crm_write(business_id, owner_user_id) and app.biz_in_assoc(business_id));
create policy opp_u on crm_opportunities for update using (app.crm_write(business_id, owner_user_id));
alter table crm_activities enable row level security;
create policy act_r on crm_activities for select using (app.crm_read(business_id, owner_user_id));
create policy act_i on crm_activities for insert with check (app.in_biz(business_id) and app.biz_role(business_id) <> 'assistant' or app.biz_role(business_id) = 'assistant' and kind = 'note');
-- Owners and managers can move activities between contacts (merge and undo merge); the text of an activity is never edited here.
create policy act_u on crm_activities for update using (app.biz_role(business_id) in ('owner','manager')) with check (app.biz_role(business_id) in ('owner','manager'));
alter table crm_tasks enable row level security;
create policy task_r on crm_tasks for select using (app.crm_read(business_id, assigned_to));
create policy task_w on crm_tasks for all using (app.crm_write(business_id, assigned_to) or assigned_to = app.uid()) with check (app.in_biz(business_id));
create policy task_reassign on crm_tasks for update using (app.biz_role(business_id) in ('owner','manager'));
alter table crm_pipelines enable row level security;
create policy pipe_r on crm_pipelines for select using (app.in_biz(business_id) or app.admin_granted(business_id));
create policy pipe_w on crm_pipelines for all using (app.biz_role(business_id) in ('owner','manager')) with check (app.biz_role(business_id) in ('owner','manager'));
alter table crm_contact_merges enable row level security;
create policy merge_all on crm_contact_merges for all using (app.biz_role(business_id) in ('owner','manager')) with check (app.biz_role(business_id) in ('owner','manager'));
alter table crm_campaigns enable row level security;
create policy camp_r on crm_campaigns for select using (app.in_biz(business_id));
create policy camp_w on crm_campaigns for all using (app.biz_role(business_id) in ('owner','manager')) with check (app.biz_role(business_id) in ('owner','manager'));
alter table tracked_links enable row level security;
create policy tl_r on tracked_links for select using (business_id is null and app.is_admin() or app.in_biz(business_id));
create policy tl_w on tracked_links for all using (app.biz_role(business_id) in ('owner','manager')) with check (app.biz_role(business_id) in ('owner','manager'));
alter table link_clicks enable row level security;
create policy lc_r on link_clicks for select using (exists (select 1 from tracked_links l where l.id = link_id and app.in_biz(l.business_id)));

alter table referrals enable row level security;
create policy ref_r on referrals for select using (app.in_biz(referring_business_id) or app.in_biz(receiving_business_id));
create policy ref_i on referrals for insert with check (referring_user_id = app.uid() and app.in_biz(referring_business_id) and app.biz_in_assoc(referring_business_id) and app.active_member()
  and app.biz_listed(receiving_business_id));
create policy ref_u on referrals for update using (app.in_biz(referring_business_id) or app.in_biz(receiving_business_id));
create policy ref_assoc on referrals as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
alter table referral_events enable row level security;
create policy refev_r on referral_events for select using (app.referral_party(referral_id) is not null);
create policy refev_i on referral_events for insert with check (app.referral_party(referral_id) is not null);

alter table bring_three_invites enable row level security;
create policy b3_r on bring_three_invites for select using (app.in_biz(sponsor_business_id) or app.has_perm('members.read'));
create policy b3_w on bring_three_invites for all using (app.in_biz(sponsor_business_id)) with check (app.in_biz(sponsor_business_id) and app.biz_in_assoc(sponsor_business_id) and sponsor_user_id = app.uid());
create policy b3_assoc on bring_three_invites as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
alter table bring_three_events enable row level security;
create policy b3e_r on bring_three_events for select using (exists (select 1 from bring_three_invites i where i.id = invite_id));
create policy b3e_i on bring_three_events for insert with check (exists (select 1 from bring_three_invites i where i.id = invite_id));

-- Notification defaults for referral and Bring Three activity.
insert into notification_event_defaults values
 ('referral.received','immediate','immediate','immediate','off'),
 ('referral.stage','immediate','off','daily','off'),
 ('bring_three.progress','immediate','off','weekly','off'),
 ('crm.task_assigned','immediate','immediate','daily','off')
on conflict (event_key) do nothing;

select app.grant_runtime();
