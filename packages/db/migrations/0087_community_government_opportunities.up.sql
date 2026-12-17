-- RR-99 (S25-0517, S25-0518, S25-0526, S25-0528): government bids and grant opportunities on industry community pages.
-- A moderator posts each opportunity with its official https source and the time the source was checked. Members track a bid in
-- their bidding portal or save a grant to their grant leads, where the source and check time travel with it.
create table community_opportunities (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  community_id uuid not null references industry_communities(id) on delete cascade,
  kind text not null check (kind in ('bid', 'grant')),
  title text not null check (length(title) between 3 and 200),
  issuer text not null check (length(issuer) between 2 and 200),
  level text check (level in ('federal','state','county','city','school_district','transit','other')),
  number text check (length(number) <= 80),
  source_url text not null check (source_url ~ '^https://' and length(source_url) <= 500),
  due_at timestamptz,
  est_value_cents bigint check (est_value_cents is null or est_value_cents >= 0),
  summary text check (length(summary) <= 2000),
  status text not null default 'open' check (status in ('open', 'closed', 'withdrawn')),
  source_checked_at timestamptz not null default now(),
  source_checked_by uuid not null references users(id),
  posted_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
create index community_opportunities_c on community_opportunities(community_id, status, due_at);
alter table community_opportunities enable row level security;
create policy assoc_scope on community_opportunities as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy co_r on community_opportunities for select using (app.community_visible(community_id));
create policy co_i on community_opportunities for insert with check (app.community_mod(community_id) and posted_by = app.uid());
create policy co_u on community_opportunities for update using (app.community_mod(community_id));

-- The bidding portal and grant leads keep the source check time; a member can record a fresh check on a tracked bid.
alter table gov_bids add column source_checked_at timestamptz, add column community_opportunity_id uuid references community_opportunities(id) on delete set null;
create unique index gov_bids_from_community on gov_bids(business_id, community_opportunity_id) where community_opportunity_id is not null;
alter table grant_leads add column source_checked_at timestamptz;
select app.grant_runtime();
