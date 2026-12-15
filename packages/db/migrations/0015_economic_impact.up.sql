-- Economic Impact Engine. Member economic activity is private by default and kept apart from THE NET's own operating revenue.
-- Amounts are integer minor units. Estimates are never counted as revenue; only payments less refunds are collected revenue.

create sequence econ_tx_no_seq;
create table econ_transactions (
  id uuid primary key default gen_random_uuid(),
  tx_no text not null unique default ('TX-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('econ_tx_no_seq')::text, 6, '0')),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id) on delete restrict,            -- reporting business
  user_id uuid not null references users(id),
  counterparty_business_id uuid references businesses(id) on delete restrict,       -- a member business, when there is one
  counterparty_name text check (length(counterparty_name) <= 200),                  -- an outside business
  referring_business_id uuid references businesses(id) on delete restrict,
  referral_id uuid references referrals(id) on delete set null,
  crm_opportunity_id uuid references crm_opportunities(id) on delete set null,
  source text not null check (source in ('referral','exchange','barter','event','o2o','match','directory','feed','community','room','sponsor','campaign','opps','gbuy','chapter','none')),
  class text not null check (class in ('services','goods','subcontract','jv','govk','sponsor','reffee','other','barter','grant','loan','invest','donation')),
  lifecycle text not null default 'estimate' check (lifecycle in ('estimate','proposal','contract','invoiced','partial','collected','completed','cancelled','refunded')),
  description text not null check (length(description) between 5 and 2000),
  industry_id int references industries(id),
  occurred_on date not null,
  currency text not null default 'USD' check (currency in ('USD','CAD','MXN','EUR','GBP')),
  contract_cents bigint not null default 0 check (contract_cents >= 0),
  invoiced_cents bigint not null default 0 check (invoiced_cents >= 0),
  verification text not null default 'self' check (verification in ('self','pending','mutual','corrected','disputed','declined','info')),
  counterparty_amount_cents bigint check (counterparty_amount_cents is null or counterparty_amount_cents >= 0),
  admin_status text check (admin_status in ('payver','docrev')),
  disclosure text not null default 'agg' check (disclosure in ('agg','recog','excl')),
  fingerprint text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (counterparty_business_id is not null or counterparty_name is not null),
  check (counterparty_business_id is null or counterparty_business_id <> business_id)
);
-- The same deal between the same two businesses on the same day for the same amount is reported once.
create unique index econ_tx_fingerprint on econ_transactions(association_id, fingerprint) where lifecycle <> 'cancelled';
create index econ_tx_biz on econ_transactions(business_id, occurred_on desc);
create index econ_tx_cp on econ_transactions(counterparty_business_id) where counterparty_business_id is not null;

create table econ_payments (
  id uuid primary key default gen_random_uuid(),
  tx_id uuid not null references econ_transactions(id) on delete restrict,
  kind text not null check (kind in ('payment','refund')),
  amount_cents bigint not null check (amount_cents > 0),
  paid_on date not null,
  reference text check (length(reference) <= 120),
  recorded_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
create table econ_events (
  id bigserial primary key,
  tx_id uuid not null references econ_transactions(id) on delete restrict,
  actor_user_id uuid references users(id),
  what text not null,
  reason text,
  detail jsonb not null default '{}',
  prev_hash text,
  hash text not null,
  at timestamptz not null default now()
);
create table econ_confirmations (
  id uuid primary key default gen_random_uuid(),
  tx_id uuid not null references econ_transactions(id) on delete restrict,
  requested_by uuid not null references users(id),
  counterparty_business_id uuid not null references businesses(id),
  status text not null default 'pending' check (status in ('pending','confirm','correct','dispute','decline','info')),
  amount_cents bigint check (amount_cents is null or amount_cents >= 0),
  note text check (length(note) <= 1000),
  responded_by uuid references users(id),
  responded_at timestamptz,
  reminders int not null default 0,
  last_reminded_at timestamptz,
  created_at timestamptz not null default now()
);
create table econ_cases (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  tx_id uuid not null references econ_transactions(id) on delete restrict,
  opened_by uuid not null references users(id),
  reason text not null check (length(reason) between 5 and 2000),
  status text not null default 'open' check (status in ('open','closed')),
  resolution text,
  closed_by uuid references users(id), closed_at timestamptz,
  created_at timestamptz not null default now()
);
create table econ_public_stats (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  period_start date not null, period_end date not null,
  payload jsonb not null,
  prepared_by uuid not null references users(id),
  approved_by uuid references users(id), approved_at timestamptz,
  created_at timestamptz not null default now()
);

create trigger econ_payments_append_only before update or delete on econ_payments for each row execute function app.append_only();
create trigger econ_events_append_only before update or delete on econ_events for each row execute function app.append_only();
create trigger econ_tx_touch before update on econ_transactions for each row execute function app.touch();
do $$
declare t text;
begin
  foreach t in array array['econ_transactions','econ_cases','econ_public_stats'] loop
    execute format('create trigger %I before insert on %I for each row execute function app.inherit_assoc()', t || '_assoc', t);
    execute format('create trigger %I before update on %I for each row execute function app.freeze_assoc()', t || '_assoc_frozen', t);
    execute format('alter table %I enable row level security', t);
    execute format('create policy assoc_scope on %I as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc())', t);
  end loop;
  foreach t in array array['econ_payments','econ_events','econ_confirmations'] loop execute format('alter table %I enable row level security', t); end loop;
end $$;

-- The reporting business sees its own records. The counterparty sees only a record it has been asked to confirm.
-- Finance reviewers with a verified session see records for review; nothing here is public.
create or replace function app.econ_party(x uuid) returns text language sql stable security definer set search_path = public as $$
  select case when app.in_biz(t.business_id) then 'reporter'
    when exists (select 1 from econ_confirmations c where c.tx_id = t.id and app.in_biz(c.counterparty_business_id)) then 'counterparty' else null end
  from econ_transactions t where t.id = x $$;
-- Reports the duplicate check needs to see across businesses: only the matching report number, nothing else.
create or replace function app.econ_fingerprint_taken(fp text) returns text language sql stable security definer set search_path = public as $$
  select tx_no from econ_transactions where fingerprint = fp and lifecycle <> 'cancelled' and association_id = app.cur_assoc() limit 1 $$;
create policy etx_r on econ_transactions for select using (app.in_biz(business_id) or app.econ_party(id) is not null or app.has_perm('finance.read'));
create policy etx_i on econ_transactions for insert with check (app.in_biz(business_id) and user_id = app.uid() and app.active_member());
create policy etx_u on econ_transactions for update using (app.in_biz(business_id) or app.econ_party(id) is not null or app.has_perm('finance.read'));
create policy epay_r on econ_payments for select using (app.econ_party(tx_id) is not null or app.has_perm('finance.read'));
create policy epay_i on econ_payments for insert with check (recorded_by = app.uid() and app.econ_party(tx_id) = 'reporter');
create policy eev_r on econ_events for select using (app.econ_party(tx_id) = 'reporter' or app.has_perm('finance.read'));
create policy eev_i on econ_events for insert with check (app.econ_party(tx_id) is not null or app.has_perm('finance.read'));
create policy ecf_r on econ_confirmations for select using (app.in_biz(counterparty_business_id) or app.econ_party(tx_id) = 'reporter' or app.has_perm('finance.read'));
create policy ecf_i on econ_confirmations for insert with check (requested_by = app.uid() and app.econ_party(tx_id) = 'reporter');
create policy ecf_u on econ_confirmations for update using (app.in_biz(counterparty_business_id) or app.econ_party(tx_id) = 'reporter');
create policy ecase_r on econ_cases for select using (app.has_perm('finance.read'));
create policy ecase_w on econ_cases for all using (app.has_perm('finance.read')) with check (app.has_perm('finance.read'));
create policy eps_r on econ_public_stats for select using (approved_at is not null or app.has_perm('finance.read'));
create policy eps_w on econ_public_stats for all using (app.has_perm('finance.read')) with check (app.has_perm('finance.read'));

insert into notification_event_defaults values ('econ.confirmation','immediate','immediate','daily','off') on conflict do nothing;
select app.grant_runtime();
