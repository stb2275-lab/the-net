-- RR-139 (C21-0156 cross-promotion requests, C21-0154 campaign collaboration; matching member app R-139). The owner or a manager of a
-- business sends one of its campaigns to partner businesses in good standing. Each partner gets its own request (a new one after a
-- decline), with the campaign name, goal, dates, the campaign link tagged utm_source=partner_<slug> and the sending business. The partner
-- (owner or manager) accepts or declines once. Both businesses see the request; the office is not involved and nothing is posted.
create table cross_promotions (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  campaign_id uuid not null references crm_campaigns(id) on delete cascade,
  from_business_id uuid not null references businesses(id) on delete cascade,
  to_business_id uuid not null references businesses(id) on delete cascade check (to_business_id <> from_business_id),
  campaign_name text not null check (length(campaign_name) between 1 and 120),
  goal text check (length(goal) <= 300),
  starts_on date, ends_on date,
  link text not null check (link ~ '^https://'),
  status text not null default 'requested' check (status in ('requested','accepted','declined')),
  sent_by uuid not null references users(id),
  sent_at timestamptz not null default now(),
  answered_by uuid references users(id),
  answered_at timestamptz
);
create unique index cross_promotions_open on cross_promotions(campaign_id, to_business_id) where status in ('requested','accepted');
create index cross_promotions_to on cross_promotions(to_business_id, status);
alter table cross_promotions enable row level security;
create policy xp_read on cross_promotions for select using (association_id = app.cur_assoc() and (app.in_biz(from_business_id) or app.in_biz(to_business_id)));
create policy xp_send on cross_promotions for insert with check (association_id = app.cur_assoc() and app.biz_role(from_business_id) in ('owner','manager') and sent_by = app.uid()
  and exists (select 1 from crm_campaigns c where c.id = campaign_id and c.business_id = from_business_id));
create policy xp_answer on cross_promotions for update using (association_id = app.cur_assoc() and app.biz_role(to_business_id) in ('owner','manager'))
  with check (association_id = app.cur_assoc() and app.biz_role(to_business_id) in ('owner','manager'));

insert into notification_event_defaults values ('crosspromo.request', 'immediate', 'off', 'off', 'off')
  on conflict (event_key) do update set in_app = 'immediate', push = 'off', email = 'off', sms = 'off';
select app.grant_runtime();
