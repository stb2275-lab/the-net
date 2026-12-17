-- Card payments through Stripe Checkout, test mode only (Steven, 15 December 2026: wire payments and dues to Stripe in test mode only; the account is
-- TruTech Services Inc). One row per checkout. The Stripe webhook, verified by signature, is the only thing that marks a payment paid.
-- Card numbers never reach THE NET: the payer types them on Stripe's own page.
create table payments (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid references businesses(id),
  user_id uuid not null references users(id),
  purpose text not null check (purpose in ('dues','sponsorship','event')),
  reference_id uuid not null,
  description text not null check (length(description) between 3 and 200),
  amount_cents int not null check (amount_cents > 0),
  currency text not null default 'usd' check (currency ~ '^[a-z]{3}$'),
  livemode boolean not null default false,
  status text not null default 'created' check (status in ('created','open','paid','expired','failed')),
  stripe_session_id text unique,
  stripe_payment_intent text,
  checkout_url text,
  period_start date,
  period_end date,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  closed_at timestamptz
);
create index payments_business on payments(business_id, created_at desc);
create index payments_user on payments(user_id, created_at desc);
create unique index one_open_checkout on payments(purpose, reference_id) where status in ('created','open');

-- Every webhook event once, so a repeated delivery changes nothing.
create table stripe_events (
  id text primary key,
  type text not null,
  livemode boolean not null,
  payment_id uuid references payments(id),
  outcome text not null,
  received_at timestamptz not null default now()
);

alter table payments enable row level security;
alter table stripe_events enable row level security;
create policy assoc_scope on payments as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
-- The payer, the owners and managers of the paying business, and the finance office read payments.
create policy pay_r on payments for select using (user_id = app.uid() or (business_id is not null and app.biz_manage(business_id)) or app.has_perm('finance.read'));
create policy pay_i on payments for insert with check (user_id = app.uid() and status = 'created' and livemode = false);
-- The payer records the Stripe session on its own new checkout; only the webhook (system) marks paid, expired or failed.
create policy pay_u on payments for update using (user_id = app.uid() and status = 'created') with check (user_id = app.uid() and status in ('created','open') and livemode = false);
-- stripe_events has no policy for the runtime role: only the webhook handler, running as the system, reads and writes it.

-- Closes the caller's own earlier checkouts for the same thing, and anyone's that are more than 30 minutes old, before a new checkout starts.
create or replace function app.close_checkouts(p_purpose text, p_ref uuid) returns void language sql volatile security definer set search_path = public as $$
  update payments set status = 'expired', closed_at = now()
  where purpose = p_purpose and reference_id = p_ref and status in ('created','open') and association_id = app.cur_assoc()
    and app.uid() is not null and (user_id = app.uid() or created_at < now() - interval '30 minutes')
$$;

insert into notification_event_defaults(event_key, in_app, push, email, sms) values ('payment.received', 'immediate', 'off', 'off', 'off') on conflict do nothing;
select app.grant_runtime();
