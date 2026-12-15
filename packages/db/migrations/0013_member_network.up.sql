-- Member network modules: one-to-ones, quote requests, jobs, discussions, resource library, Business Wanted and bartering.
-- Every row belongs to an association and is visible only to active members of it. Writes come from a member business.

create table one_to_ones (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id) on delete cascade,          -- requester
  requester_user_id uuid not null references users(id),
  partner_business_id uuid not null references businesses(id) on delete cascade,
  proposed_times timestamptz[] not null default '{}' check (cardinality(proposed_times) <= 3),
  scheduled_at timestamptz,
  location text check (length(location) <= 300),
  agenda text check (length(agenda) <= 1000),
  status text not null default 'requested' check (status in ('requested','accepted','declined','completed','canceled')),
  requester_notes text check (length(requester_notes) <= 4000),
  partner_notes text check (length(partner_notes) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (business_id <> partner_business_id)
);
create index one_to_ones_parties on one_to_ones(business_id, partner_business_id);

create table quote_requests (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id) on delete cascade,
  requester_user_id uuid not null references users(id),
  provider_business_id uuid references businesses(id) on delete cascade,          -- null means open to members in the industry
  industry_id int references industries(id),
  title text not null check (length(title) between 3 and 160),
  details text not null check (length(details) between 5 and 4000),
  budget_cents bigint check (budget_cents is null or budget_cents >= 0),
  needed_by date,
  status text not null default 'open' check (status in ('open','awarded','closed')),
  created_at timestamptz not null default now()
);
create table quote_responses (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references quote_requests(id) on delete cascade,
  business_id uuid not null references businesses(id) on delete cascade,
  user_id uuid not null references users(id),
  amount_cents bigint not null check (amount_cents >= 0),
  details text not null check (length(details) between 5 and 4000),
  valid_until date,
  status text not null default 'submitted' check (status in ('submitted','accepted','declined','withdrawn')),
  created_at timestamptz not null default now(),
  unique (request_id, business_id)
);

create table jobs (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id) on delete cascade,
  user_id uuid not null references users(id),
  title text not null check (length(title) between 3 and 160),
  kind text not null check (kind in ('full_time','part_time','contract','internship','apprenticeship')),
  location text check (length(location) <= 160),
  pay_text text check (length(pay_text) <= 120),
  description text not null check (length(description) between 20 and 8000),
  apply_url text check (apply_url ~ '^https://' and length(apply_url) <= 500),
  apply_email citext,
  status text not null default 'open' check (status in ('open','filled','closed')),
  created_at timestamptz not null default now(),
  check (apply_url is not null or apply_email is not null)
);

create table discussions (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid references businesses(id) on delete set null,
  author_user_id uuid not null references users(id),
  category text not null check (category in ('general','referrals','marketing','finance','operations','hiring','technology','legal','events','wins')),
  title text not null check (length(title) between 3 and 160),
  body text not null check (length(body) between 5 and 8000),
  locked boolean not null default false,
  last_reply_at timestamptz,
  created_at timestamptz not null default now()
);
create table discussion_replies (
  id uuid primary key default gen_random_uuid(),
  discussion_id uuid not null references discussions(id) on delete cascade,
  author_user_id uuid not null references users(id),
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);

create table resources (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid references businesses(id) on delete set null,
  user_id uuid not null references users(id),
  title text not null check (length(title) between 3 and 160),
  kind text not null check (kind in ('guide','template','checklist','video','tool','article','official_source')),
  category text not null check (length(category) between 2 and 60),
  url text not null check (url ~ '^https://' and length(url) <= 500),
  description text check (length(description) <= 2000),
  created_at timestamptz not null default now()
);

create table exchange_posts (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id) on delete cascade,
  user_id uuid not null references users(id),
  kind text not null check (kind in ('wanted','barter')),
  title text not null check (length(title) between 3 and 160),
  details text not null check (length(details) between 5 and 4000),
  offering text check (length(offering) <= 1000),                  -- barter: what this business gives
  seeking text check (length(seeking) <= 1000),                    -- barter: what it wants in return
  estimated_value_cents bigint check (estimated_value_cents is null or estimated_value_cents >= 0),
  industry_id int references industries(id),
  status text not null default 'open' check (status in ('open','matched','closed')),
  created_at timestamptz not null default now(),
  check (kind <> 'barter' or (offering is not null and seeking is not null))
);
create table exchange_responses (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references exchange_posts(id) on delete cascade,
  business_id uuid not null references businesses(id) on delete cascade,
  user_id uuid not null references users(id),
  message text not null check (length(message) between 5 and 2000),
  status text not null default 'sent' check (status in ('sent','accepted','declined')),
  created_at timestamptz not null default now(),
  unique (post_id, business_id)
);

-- Association scope, triggers and row level security.
do $$
declare t text;
begin
  foreach t in array array['one_to_ones','quote_requests','jobs','discussions','resources','exchange_posts'] loop
    execute format('create trigger %I before insert on %I for each row execute function app.inherit_assoc()', t || '_assoc', t);
    execute format('create trigger %I before update on %I for each row execute function app.freeze_assoc()', t || '_assoc_frozen', t);
    execute format('alter table %I enable row level security', t);
    execute format('create policy assoc_scope on %I as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc())', t);
  end loop;
  foreach t in array array['quote_responses','discussion_replies','exchange_responses'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;
create trigger one_to_ones_touch before update on one_to_ones for each row execute function app.touch();

-- One-to-ones: only the two businesses see them.
create policy o2o_r on one_to_ones for select using (app.in_biz(business_id) or app.in_biz(partner_business_id));
create policy o2o_i on one_to_ones for insert with check (app.in_biz(business_id) and requester_user_id = app.uid() and app.active_member() and app.biz_listed(partner_business_id));
create policy o2o_u on one_to_ones for update using (app.in_biz(business_id) or app.in_biz(partner_business_id));

-- Quotes: a direct request is seen by the two businesses; an open request by every active member.
create policy qr_r on quote_requests for select using (app.in_biz(business_id) or app.in_biz(provider_business_id) or (provider_business_id is null and app.active_member()));
create policy qr_i on quote_requests for insert with check (app.in_biz(business_id) and requester_user_id = app.uid() and app.active_member());
create policy qr_u on quote_requests for update using (app.in_biz(business_id));
create policy qs_r on quote_responses for select using (app.in_biz(business_id) or exists (select 1 from quote_requests q where q.id = request_id and app.in_biz(q.business_id)));
create policy qs_i on quote_responses for insert with check (app.in_biz(business_id) and user_id = app.uid() and app.active_member()
  and exists (select 1 from quote_requests q where q.id = request_id and q.status = 'open' and q.business_id <> quote_responses.business_id));
create policy qs_u on quote_responses for update using (app.in_biz(business_id) or exists (select 1 from quote_requests q where q.id = request_id and app.in_biz(q.business_id)));

-- Jobs, discussions, resources and exchange posts: readable by active members, written by their own business or author.
create policy jobs_r on jobs for select using (app.active_member() or app.in_biz(business_id));
create policy jobs_w on jobs for all using (app.in_biz(business_id)) with check (app.in_biz(business_id) and user_id = app.uid() and app.active_member());
create policy disc_r on discussions for select using (app.active_member());
create policy disc_i on discussions for insert with check (author_user_id = app.uid() and app.active_member());
create policy disc_u on discussions for update using (author_user_id = app.uid() or app.has_perm('content.moderate'));
create policy dr_r on discussion_replies for select using (exists (select 1 from discussions d where d.id = discussion_id));
create policy dr_i on discussion_replies for insert with check (author_user_id = app.uid() and app.active_member()
  and exists (select 1 from discussions d where d.id = discussion_id and not d.locked));
create policy res_r on resources for select using (app.active_member());
create policy res_i on resources for insert with check (user_id = app.uid() and app.active_member());
create policy res_d on resources for delete using (user_id = app.uid() or app.has_perm('content.moderate'));
create policy ex_r on exchange_posts for select using (app.active_member() or app.in_biz(business_id));
create policy ex_w on exchange_posts for all using (app.in_biz(business_id)) with check (app.in_biz(business_id) and user_id = app.uid() and app.active_member());
create policy exr_r on exchange_responses for select using (app.in_biz(business_id) or exists (select 1 from exchange_posts p where p.id = post_id and app.in_biz(p.business_id)));
create policy exr_i on exchange_responses for insert with check (app.in_biz(business_id) and user_id = app.uid() and app.active_member()
  and exists (select 1 from exchange_posts p where p.id = post_id and p.status = 'open' and p.business_id <> exchange_responses.business_id));
create policy exr_u on exchange_responses for update using (exists (select 1 from exchange_posts p where p.id = post_id and app.in_biz(p.business_id)));

insert into notification_event_defaults values
  ('one_to_one.request','immediate','immediate','off','off'),
  ('quote.received','immediate','immediate','daily','off'),
  ('exchange.response','immediate','off','daily','off'),
  ('discussion.reply','immediate','off','daily','off')
on conflict do nothing;

select app.grant_runtime();
