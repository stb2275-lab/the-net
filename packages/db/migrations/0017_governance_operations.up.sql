-- Governance and association operations: board portal, committees, member recognition, credentials, government affairs,
-- group buying, ad manager, and the association revenue ledger with monthly statements.
-- None of these tables takes a payment. Ledger entries are recorded by staff from the processor's settlement report.

-- New staff permissions. super_admin already holds every permission.
insert into admin_roles(key, name, permissions) values
 ('board_secretary','Board secretary', array['board.manage','committees.manage']),
 ('programs_admin','Programs administrator', array['awards.manage','credentials.verify','policy.manage','policy.approve','groupbuy.manage'])
on conflict (key) do nothing;
update admin_roles set permissions = array(select distinct unnest(permissions || array['finance.record'])) where key = 'finance_admin';
update admin_roles set permissions = array(select distinct unnest(permissions || array['ads.manage'])) where key = 'sponsor_manager';

-- ---------------------------------------------------------------- board portal
create table board_seats (
  association_id uuid not null default app.cur_assoc() references associations(id),
  user_id uuid not null references users(id),
  title text not null default 'Director' check (length(title) between 2 and 80),
  term_start date not null default current_date,
  term_end date,
  active boolean not null default true,
  primary key (association_id, user_id)
);
create table board_meetings (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  title text not null check (length(title) between 3 and 160),
  meets_at timestamptz not null,
  location text check (length(location) <= 300),
  agenda text not null check (length(agenda) between 3 and 10000),
  packet_urls text[] not null default '{}' check (cardinality(packet_urls) <= 20),
  minutes text check (length(minutes) <= 50000),
  minutes_approved_at timestamptz,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
create table motions (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  meeting_id uuid references board_meetings(id) on delete set null,
  text text not null check (length(text) between 5 and 4000),
  method text not null check (method in ('secret','roll_call')),
  majority text not null default 'simple' check (majority in ('simple','two_thirds')),
  quorum int not null check (quorum >= 1),
  voters uuid[] not null check (cardinality(voters) >= 1),
  status text not null default 'draft' check (status in ('draft','open','closed')),
  closes_at timestamptz,
  result text check (result in ('passed','failed','no_quorum')),
  yes int, no int, abstain int, cast_count int,
  certified_by uuid references users(id), certified_at timestamptz,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
-- Who voted is kept apart from how they voted for secret ballots. Ballots carry no user id.
create table motion_participation (
  motion_id uuid not null references motions(id) on delete cascade,
  user_id uuid not null references users(id),
  kind text not null check (kind in ('voted','recused')),
  at timestamptz not null default now(),
  primary key (motion_id, user_id)
);
create table motion_ballots (
  id bigserial primary key,
  motion_id uuid not null references motions(id) on delete cascade,
  choice text not null check (choice in ('yes','no','abstain'))
);
create table motion_roll_votes (
  motion_id uuid not null references motions(id) on delete cascade,
  user_id uuid not null references users(id),
  choice text not null check (choice in ('yes','no','abstain')),
  at timestamptz not null default now(),
  primary key (motion_id, user_id)
);
create trigger motion_ballots_append_only before update or delete on motion_ballots for each row execute function app.append_only();
create trigger motion_roll_votes_append_only before update or delete on motion_roll_votes for each row execute function app.append_only();
create trigger motion_participation_append_only before update or delete on motion_participation for each row execute function app.append_only();

-- ---------------------------------------------------------------- committees
create table committees (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  name text not null check (length(name) between 2 and 120),
  charter text not null check (length(charter) between 10 and 4000),
  chair_user_id uuid references users(id),
  status text not null default 'active' check (status in ('active','dissolved')),
  created_at timestamptz not null default now(),
  unique (association_id, name)
);
create table committee_members (
  committee_id uuid not null references committees(id) on delete cascade,
  user_id uuid not null references users(id),
  role text not null default 'member' check (role in ('chair','member')),
  primary key (committee_id, user_id)
);
create table committee_records (
  id uuid primary key default gen_random_uuid(),
  committee_id uuid not null references committees(id) on delete cascade,
  kind text not null check (kind in ('agenda','minutes','report','decision')),
  title text not null check (length(title) between 3 and 160),
  body text not null check (length(body) between 3 and 20000),
  meets_on date,
  author_user_id uuid not null references users(id),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- member recognition
create table recognition_awards (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  category text not null check (category in ('Business Impact Leader','Top Business Connector','Community Contributor','Outstanding Referral Partner',
    'Industry Collaboration Leader','Member Spotlight of the Month','Emerging Business Leader','Outstanding Event Organizer')),
  title text not null check (length(title) between 3 and 160),
  criteria text not null check (length(criteria) between 10 and 4000),   -- published before nominations open
  period text not null check (length(period) between 3 and 40),
  status text not null default 'nominations' check (status in ('nominations','review','decided','closed')),
  nominations_close date,
  honoree_user_id uuid references users(id),
  decision_reason text,
  decided_by uuid references users(id), decided_at timestamptz,
  honoree_public boolean,                                                 -- null until the honoree chooses
  created_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
create table award_nominations (
  id uuid primary key default gen_random_uuid(),
  award_id uuid not null references recognition_awards(id) on delete cascade,
  nominee_user_id uuid not null references users(id),
  nominator_user_id uuid not null references users(id),
  reason text not null check (length(reason) between 20 and 2000),
  created_at timestamptz not null default now(),
  unique (award_id, nominee_user_id, nominator_user_id),
  check (nominee_user_id <> nominator_user_id)
);
create table award_conflicts (
  award_id uuid not null references recognition_awards(id) on delete cascade,
  user_id uuid not null references users(id),
  note text check (length(note) <= 500),
  at timestamptz not null default now(),
  primary key (award_id, user_id)
);

-- ---------------------------------------------------------------- credentials
create table credentials (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id) on delete cascade,
  kind text not null check (kind in ('Business license','Contractor license','Professional license','General liability insurance','Workers compensation insurance','Bond','Certification','Company registration')),
  issuer text not null check (length(issuer) between 2 and 160),
  number_enc text,                                                        -- kept private; never shown to other members
  number_last4 text check (number_last4 ~ '^[A-Za-z0-9]{1,4}$'),
  expires_on date,
  evidence_media_id uuid references media_assets(id),
  verify_url text check (verify_url ~ '^https://' and length(verify_url) <= 500),
  status text not null default 'submitted' check (status in ('submitted','verified','rejected','expired','withdrawn')),
  show_on_profile boolean not null default true,
  reviewed_by uuid references users(id), reviewed_at timestamptz, review_note text,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- government affairs
create table policy_items (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  jurisdiction text not null check (length(jurisdiction) between 2 and 80),
  ident text not null check (length(ident) between 1 and 60),
  title text not null check (length(title) between 3 and 200),
  stage text not null check (stage in ('Introduced','In committee','Passed one chamber','Passed','Enacted','Failed','Withdrawn','Proposed rule','Final rule','Public hearing')),
  official_url text not null check (official_url ~ '^https://' and length(official_url) <= 500),
  summary text not null check (length(summary) between 10 and 6000),     -- factual summary of the official text
  topics text[] not null default '{}',
  meeting_on date, comment_closes_on date,
  position text check (length(position) <= 6000),                        -- network position, shown only after approval
  position_status text not null default 'none' check (position_status in ('none','draft','approved')),
  position_approved_by uuid references users(id), position_approved_at timestamptz,
  checked_at timestamptz not null default now(),
  created_by uuid not null references users(id),
  removed boolean not null default false,
  created_at timestamptz not null default now()
);
create table policy_follows (
  user_id uuid not null references users(id) on delete cascade,
  association_id uuid not null default app.cur_assoc() references associations(id),
  topics text[] not null default '{}',
  primary key (association_id, user_id)
);

-- ---------------------------------------------------------------- group buying
create table group_buys (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  title text not null check (length(title) between 3 and 120),
  item text not null check (length(item) between 2 and 160),
  unit text not null check (length(unit) between 1 and 30),
  details text check (length(details) <= 4000),
  interest_closes_on date,
  status text not null default 'open' check (status in ('open','offer_chosen','closed','cancelled')),
  published_total int,
  published_total_at timestamptz,
  final_offer_id uuid,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
create table group_buy_interest (
  group_buy_id uuid not null references group_buys(id) on delete cascade,
  business_id uuid not null references businesses(id) on delete cascade,
  qty int not null check (qty between 1 and 1000000),
  note text check (length(note) <= 500),
  accepted_final boolean,                                                 -- each buyer accepts the final offer on their own
  updated_by uuid not null references users(id),
  updated_at timestamptz not null default now(),
  primary key (group_buy_id, business_id)
);
create table group_buy_offers (
  id uuid primary key default gen_random_uuid(),
  group_buy_id uuid not null references group_buys(id) on delete cascade,
  supplier text not null check (length(supplier) between 2 and 120),
  unit_price_cents bigint not null check (unit_price_cents > 0),
  min_qty int not null default 1 check (min_qty >= 1),
  delivery_terms text not null check (length(delivery_terms) between 3 and 300),
  valid_until date,
  created_at timestamptz not null default now()
);
alter table group_buys add constraint group_buys_final_offer foreign key (final_offer_id) references group_buy_offers(id);

-- ---------------------------------------------------------------- ad manager
create table ad_placements (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  sponsor_name text not null check (length(sponsor_name) between 2 and 120),
  business_id uuid references businesses(id),
  slot text not null check (slot in ('home','feed','events','directory_footer','newsletter')),
  headline text not null check (length(headline) between 3 and 90),
  body text check (length(body) <= 280),
  image_media_id uuid references media_assets(id),
  target_url text not null check (target_url ~ '^https://' and length(target_url) <= 500),
  starts_on date not null, ends_on date not null,
  exclusive boolean not null default false,
  status text not null default 'pending' check (status in ('pending','approved','rejected','paused','ended')),
  review_note text, reviewed_by uuid references users(id), reviewed_at timestamptz,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);
create table ad_clicks (
  id bigserial primary key,
  ad_id uuid not null references ad_placements(id) on delete cascade,
  day date not null default current_date,
  visitor_hash text not null,
  unique (ad_id, day, visitor_hash)
);

-- ---------------------------------------------------------------- association revenue ledger and statements
-- Kept apart from member economic activity. Staff record settled receipts from the payment processor's settlement report.
create table association_fee_basis (
  association_id uuid primary key references associations(id),
  rate_pct numeric(6,3) not null default 0 check (rate_pct between 0 and 100),
  tiers jsonb not null default '[]',                                      -- [{"upToCents": 100000, "ratePct": 5}, {"upToCents": null, "ratePct": 3}]
  eligible text[] not null default array['dues','joining'],
  accepted_at timestamptz, accepted_by uuid references users(id),
  set_by uuid references users(id), set_at timestamptz not null default now()
);
create table association_ledger (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  entry_date date not null,
  kind text not null check (kind in ('receipt','refund','dispute_lost','dispute_won')),
  category text not null check (category in ('dues','joining','events','sponsorship','advertising','courses','donations','other')),
  amount_cents bigint not null check (amount_cents > 0),
  original_date date,                                                     -- for refunds and disputes, the date of the original receipt
  processor_ref text check (length(processor_ref) <= 120),
  note text check (length(note) <= 500),
  recorded_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
create trigger association_ledger_append_only before update or delete on association_ledger for each row execute function app.append_only();
create index association_ledger_month on association_ledger(association_id, entry_date);

-- ---------------------------------------------------------------- scoping and policies
do $$
declare t text;
begin
  foreach t in array array['board_meetings','motions','committees','recognition_awards','credentials','policy_items','group_buys','ad_placements','association_ledger','board_seats','policy_follows'] loop
    execute format('create trigger %I before insert on %I for each row execute function app.inherit_assoc()', t || '_assoc', t);
    execute format('create trigger %I before update on %I for each row execute function app.freeze_assoc()', t || '_assoc_frozen', t);
    execute format('alter table %I enable row level security', t);
    execute format('create policy assoc_scope on %I as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc())', t);
  end loop;
  foreach t in array array['motion_participation','motion_ballots','motion_roll_votes','committee_members','committee_records','award_nominations','award_conflicts',
    'group_buy_interest','group_buy_offers','ad_clicks','association_fee_basis'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

create or replace function app.on_board() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from board_seats where association_id = app.cur_assoc() and user_id = app.uid() and active and (term_end is null or term_end >= current_date)) $$;
create or replace function app.board_ok() returns boolean language sql stable as $$ select app.on_board() or app.has_perm('board.manage') $$;

create policy bs_r on board_seats for select using (app.board_ok() or app.active_member());
create policy bs_w on board_seats for all using (app.has_perm('board.manage')) with check (app.has_perm('board.manage'));
create policy bmt_r on board_meetings for select using (app.board_ok());
create policy bmt_w on board_meetings for all using (app.has_perm('board.manage')) with check (app.has_perm('board.manage'));
create policy mo_r on motions for select using (app.board_ok());
create policy mo_w on motions for all using (app.has_perm('board.manage')) with check (app.has_perm('board.manage'));
create policy mp_r on motion_participation for select using (exists (select 1 from motions m where m.id = motion_id) );
create policy mp_i on motion_participation for insert with check (user_id = app.uid() and exists (select 1 from motions m where m.id = motion_id and m.status = 'open' and app.uid() = any(m.voters)));
-- Secret ballots are never read row by row; tallies come from app.motion_tally.
create policy mb_i on motion_ballots for insert with check (exists (select 1 from motions m where m.id = motion_id and m.status = 'open' and m.method = 'secret' and app.uid() = any(m.voters)));
create policy mrv_r on motion_roll_votes for select using (user_id = app.uid() or exists (select 1 from motions m where m.id = motion_id and m.status = 'closed'));
create policy mrv_i on motion_roll_votes for insert with check (user_id = app.uid() and exists (select 1 from motions m where m.id = motion_id and m.status = 'open' and m.method = 'roll_call' and app.uid() = any(m.voters)));
create or replace function app.motion_tally(m uuid) returns table(cast_count int, yes int, no int, abstain int, recused int) language sql stable security definer set search_path = public as $$
  select (select count(*)::int from motion_participation where motion_id = m and kind = 'voted'),
    coalesce((select count(*)::int from motion_ballots where motion_id = m and choice = 'yes'), 0) + coalesce((select count(*)::int from motion_roll_votes where motion_id = m and choice = 'yes'), 0),
    coalesce((select count(*)::int from motion_ballots where motion_id = m and choice = 'no'), 0) + coalesce((select count(*)::int from motion_roll_votes where motion_id = m and choice = 'no'), 0),
    coalesce((select count(*)::int from motion_ballots where motion_id = m and choice = 'abstain'), 0) + coalesce((select count(*)::int from motion_roll_votes where motion_id = m and choice = 'abstain'), 0),
    (select count(*)::int from motion_participation where motion_id = m and kind = 'recused')
  where exists (select 1 from motions x where x.id = m and x.association_id = app.cur_assoc() and (app.board_ok())) $$;

create or replace function app.committee_member(c uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from committee_members where committee_id = c and user_id = app.uid()) $$;
create policy cmt_r on committees for select using (app.active_member() or app.has_perm('committees.manage'));
create policy cmt_w on committees for all using (app.has_perm('committees.manage')) with check (app.has_perm('committees.manage'));
create policy cmm_r on committee_members for select using (app.active_member() or app.has_perm('committees.manage'));
create policy cmm_w on committee_members for all using (app.has_perm('committees.manage')) with check (app.has_perm('committees.manage'));
create policy cmr_r on committee_records for select using (app.committee_member(committee_id) or app.board_ok() or app.has_perm('committees.manage'));
create policy cmr_i on committee_records for insert with check (author_user_id = app.uid() and (app.committee_member(committee_id) or app.has_perm('committees.manage')));

create policy ra_r on recognition_awards for select using (app.active_member() or app.has_perm('awards.manage'));
create policy ra_i on recognition_awards for insert with check (app.has_perm('awards.manage') and created_by = app.uid());
create policy ra_u on recognition_awards for update using (app.has_perm('awards.manage') or honoree_user_id = app.uid());
create policy an_r on award_nominations for select using (nominator_user_id = app.uid() or app.has_perm('awards.manage'));
create policy an_i on award_nominations for insert with check (nominator_user_id = app.uid() and app.active_member()
  and exists (select 1 from recognition_awards a where a.id = award_id and a.status = 'nominations'));
create policy ac_r on award_conflicts for select using (user_id = app.uid() or app.has_perm('awards.manage'));
create policy ac_i on award_conflicts for insert with check (user_id = app.uid());

create policy cr_r on credentials for select using (app.in_biz(business_id) or app.has_perm('credentials.verify')
  or (status = 'verified' and show_on_profile and app.active_member()));
create policy cr_i on credentials for insert with check (app.biz_manage(business_id) and created_by = app.uid() and status = 'submitted');
create policy cr_u on credentials for update using (app.biz_manage(business_id) or app.has_perm('credentials.verify'));

create policy pi_r on policy_items for select using ((not removed and app.active_member()) or app.has_perm('policy.manage'));
create policy pi_w on policy_items for all using (app.has_perm('policy.manage')) with check (app.has_perm('policy.manage'));
create policy pf_rw on policy_follows for all using (user_id = app.uid()) with check (user_id = app.uid());
-- Followers of a topic, for update notices only; callers must hold policy.manage.
create or replace function app.policy_followers(tp text[]) returns setof uuid language sql stable security definer set search_path = public as $$
  select user_id from policy_follows where association_id = app.cur_assoc() and topics && tp and app.has_perm('policy.manage') $$;

create policy gb_r on group_buys for select using (app.active_member() or app.has_perm('groupbuy.manage'));
create policy gb_w on group_buys for all using (app.has_perm('groupbuy.manage')) with check (app.has_perm('groupbuy.manage'));
-- A business's quantity is private to that business and the network office.
create policy gbi_r on group_buy_interest for select using (app.in_biz(business_id) or app.has_perm('groupbuy.manage'));
create policy gbi_w on group_buy_interest for all using (app.biz_manage(business_id)) with check (app.biz_manage(business_id) and updated_by = app.uid());
create policy gbo_r on group_buy_offers for select using (exists (select 1 from group_buys g where g.id = group_buy_id));
create policy gbo_w on group_buy_offers for all using (app.has_perm('groupbuy.manage')) with check (app.has_perm('groupbuy.manage'));

create policy ad_r on ad_placements for select using (app.has_perm('ads.manage') or created_by = app.uid() or (business_id is not null and app.in_biz(business_id))
  or (status = 'approved' and current_date between starts_on and ends_on));
create policy ad_i on ad_placements for insert with check (created_by = app.uid() and status = 'pending' and (app.has_perm('ads.manage') or (business_id is not null and app.biz_manage(business_id))));
create policy ad_u on ad_placements for update using (app.has_perm('ads.manage'));
create policy adc_i on ad_clicks for insert with check (exists (select 1 from ad_placements a where a.id = ad_id and a.status = 'approved'));
create policy adc_r on ad_clicks for select using (exists (select 1 from ad_placements a where a.id = ad_id and (app.has_perm('ads.manage') or a.created_by = app.uid() or (a.business_id is not null and app.in_biz(a.business_id)))));

create policy afb_r on association_fee_basis for select using (association_id = app.cur_assoc() and (app.has_perm('finance.read') or app.has_perm('platform.billing.manage')));
create policy afb_w on association_fee_basis for all using (app.has_perm('platform.billing.manage')) with check (app.has_perm('platform.billing.manage'));
create policy al_r on association_ledger for select using (app.has_perm('finance.read'));
create policy al_i on association_ledger for insert with check (app.has_perm('finance.record') and recorded_by = app.uid());

insert into notification_event_defaults values ('board.motion','immediate','immediate','daily','off'), ('award.update','immediate','immediate','weekly','off'),
  ('credential.update','immediate','off','daily','off'), ('policy.update','immediate','off','weekly','off'), ('groupbuy.update','immediate','off','weekly','off'),
  ('ad.update','immediate','off','daily','off') on conflict do nothing;
select app.grant_runtime();
