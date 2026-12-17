-- CRM marketing returns and monthly plan (from the V8 engineering source 0037). Spend is entered by hand; nothing is pulled from ad networks.
-- Paid-media figures are manual, USD, campaign lifetime to date; never represented as provider-verified.
create table crm_campaign_metrics (
 campaign_id uuid primary key references crm_campaigns(id) on delete cascade,
 business_id uuid not null references businesses(id) on delete cascade,
 spend_cents bigint not null check(spend_cents between 0 and 100000000000),
 impressions bigint not null check(impressions between 0 and 100000000000),
 ad_clicks bigint not null check(ad_clicks between 0 and 100000000000 and ad_clicks<=impressions),
 captured_on date not null default current_date,
 updated_by uuid not null references users(id),
 updated_at timestamptz not null default now()
);
create table crm_marketing_plan (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references businesses(id) on delete cascade,
 month date not null check(extract(day from month)=1),
 objective text not null check(length(objective) between 1 and 200),
 channel text not null check(length(channel) between 1 and 80),
 budget_cents bigint not null default 0 check(budget_cents between 0 and 100000000000),
 lead_goal int not null default 0 check(lead_goal between 0 and 1000000),
 status text not null default 'planned' check(status in ('planned','active','completed','canceled')),
 created_by uuid not null references users(id),
 created_at timestamptz not null default now()
);
alter table crm_campaign_metrics enable row level security;
alter table crm_marketing_plan enable row level security;
create policy metric_r on crm_campaign_metrics for select using (app.biz_in_assoc(business_id) and app.biz_role(business_id) in ('owner','manager'));
create policy metric_w on crm_campaign_metrics for all using (app.biz_in_assoc(business_id) and app.biz_role(business_id) in ('owner','manager')) with check (app.biz_in_assoc(business_id) and app.biz_role(business_id) in ('owner','manager') and exists(select 1 from crm_campaigns c where c.id=campaign_id and c.business_id=crm_campaign_metrics.business_id));
create policy plan_r on crm_marketing_plan for select using (app.biz_in_assoc(business_id) and app.biz_role(business_id) in ('owner','manager'));
create policy plan_w on crm_marketing_plan for all using (app.biz_in_assoc(business_id) and app.biz_role(business_id) in ('owner','manager')) with check (app.biz_in_assoc(business_id) and app.biz_role(business_id) in ('owner','manager'));
select app.grant_runtime();
