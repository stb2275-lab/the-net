-- B-15 Member-only offers: a member business offers a saving to other members; each claim gets a single-use code with a QR pass; the offering
-- business redeems the code once; redemption limits are enforced; savings count only when the seller records them and the buyer confirms them.
create table member_offers (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id) on delete cascade,
  title text not null check (length(title) between 3 and 120),
  details text not null check (length(details) between 10 and 2000),
  terms text check (length(terms) <= 2000),
  starts_on date not null default current_date,
  ends_on date,
  total_limit int check (total_limit is null or total_limit between 1 and 100000),
  per_member_limit int not null default 1 check (per_member_limit between 1 and 100),
  status text not null default 'active' check (status in ('active','paused','ended')),
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on)
);
create index member_offers_live on member_offers(association_id, status, ends_on);
create trigger member_offers_touch before update on member_offers for each row execute function app.touch();

create table offer_claims (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  offer_id uuid not null references member_offers(id) on delete cascade,
  claimant_business_id uuid not null references businesses(id) on delete cascade,
  claimant_user_id uuid not null references users(id),
  code text not null unique check (code ~ '^[A-Z2-9]{10}$'),
  status text not null default 'claimed' check (status in ('claimed','redeemed','void')),
  claimed_at timestamptz not null default now(),
  redeemed_at timestamptz,
  redeemed_by uuid references users(id),
  savings_cents int check (savings_cents is null or savings_cents >= 0),
  savings_confirmed_at timestamptz,
  savings_disputed_at timestamptz
);
create index offer_claims_offer on offer_claims(offer_id, status);
create index offer_claims_claimant on offer_claims(claimant_business_id, claimed_at desc);

alter table member_offers enable row level security;
alter table offer_claims enable row level security;
create policy assoc_scope on member_offers as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy assoc_scope on offer_claims as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
-- Offers are for members: active members see them; the offering business always sees its own.
create policy mo_r on member_offers for select using (app.in_biz(business_id) or app.active_member() or app.has_perm('content.moderate'));
create policy mo_w on member_offers for all using (app.biz_manage(business_id) or app.has_perm('content.moderate')) with check (app.biz_manage(business_id) or app.has_perm('content.moderate'));
-- A claim is seen by the claimant business and by the offering business, never by other members.
create or replace function app.offer_owner(o uuid) returns uuid language sql stable security definer set search_path = public as $$ select business_id from member_offers where id = o $$;
-- How many claims an offer has used, for its limit, without showing who claimed it.
create or replace function app.offer_claims_used(o uuid) returns int language sql stable security definer set search_path = public as $$ select count(*)::int from offer_claims where offer_id = o and status <> 'void' $$;
create policy oc_r on offer_claims for select using (app.in_biz(claimant_business_id) or app.in_biz(app.offer_owner(offer_id)) or app.has_perm('content.moderate'));
create policy oc_i on offer_claims for insert with check (claimant_user_id = app.uid() and app.biz_manage(claimant_business_id) and status = 'claimed' and app.active_member());
-- The offering business redeems; the claimant confirms or disputes the saving. Routes check which columns each side changes.
create policy oc_u on offer_claims for update using (app.biz_manage(app.offer_owner(offer_id)) or app.biz_manage(claimant_business_id));

insert into notification_event_defaults(event_key, in_app, push, email, sms) values
  ('offer.claimed', 'immediate', 'off', 'off', 'off'),
  ('offer.redeemed', 'immediate', 'off', 'off', 'off')
on conflict do nothing;
select app.grant_runtime();
