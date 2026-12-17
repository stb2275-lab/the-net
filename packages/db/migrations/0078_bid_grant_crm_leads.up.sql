-- RR-85 (S25-0413, S25-0414): government bids and grant projects are tracked in the business's CRM. Each bid becomes a deal in
-- the Bids pipeline and each grant project a deal in the Grants pipeline (source bid or grant), and the deal follows the bid or
-- project as its status changes: stage, value, expected close, and won or lost with the reason. One deal per bid or project.
alter table crm_opportunities add column gov_bid_id uuid unique references gov_bids(id) on delete set null,
  add column grant_project_id uuid unique references grant_projects(id) on delete set null;

create function app.crm_track_deal(biz uuid, pkind text, pname text, pstages jsonb, link_col text, link_id uuid, owner_id uuid, dname text,
  dvalue bigint, dclose date, dstage text, dstatus text, dloss text) returns uuid
language plpgsql security definer set search_path = public as $$
declare pid uuid; st jsonb; sk text; prob int; oid uuid;
begin
  if link_col not in ('gov_bid_id', 'grant_project_id') then raise exception 'bad link column'; end if;
  select id, stages into pid, st from crm_pipelines where business_id = biz and kind = pkind and archived_at is null order by created_at limit 1;
  if pid is null then
    insert into crm_pipelines(business_id, kind, name, stages) values (biz, pkind, pname, pstages) returning id, stages into pid, st;
  end if;
  -- Use the mapped stage when the pipeline has it; otherwise its first open, won or lost stage.
  select x->>'key', (x->>'probability')::int into sk, prob from jsonb_array_elements(st) x where x->>'key' = dstage;
  if sk is null then
    select x->>'key', (x->>'probability')::int into sk, prob from jsonb_array_elements(st) with ordinality e(x, n)
      where case dstatus when 'won' then x->>'terminal' = 'won' when 'lost' then x->>'terminal' = 'lost' else x->>'terminal' is null end order by n limit 1;
  end if;
  execute format('select id from crm_opportunities where %I = $1', link_col) into oid using link_id;
  if oid is null then
    execute format('insert into crm_opportunities(business_id, pipeline_id, stage_key, name, value_cents, probability, expected_close, owner_user_id, status, loss_reason, won_at, lost_at, source, created_by, %I)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, case when $9 = ''won'' then now() end, case when $9 = ''lost'' then now() end, $11, $8, $12) returning id', link_col)
      into oid using biz, pid, sk, left(dname, 200), dvalue, prob, dclose, owner_id, dstatus, dloss, case pkind when 'bids' then 'bid' else 'grant' end, link_id;
  else
    update crm_opportunities set stage_key = coalesce(sk, stage_key), name = left(dname, 200), value_cents = dvalue, probability = coalesce(prob, probability), expected_close = dclose,
      won_at = case when dstatus = 'won' then coalesce(won_at, now()) end, lost_at = case when dstatus = 'lost' then coalesce(lost_at, now()) end,
      status = dstatus, loss_reason = dloss where id = oid;
  end if;
  return oid;
end $$;
revoke all on function app.crm_track_deal(uuid, text, text, jsonb, text, uuid, uuid, text, bigint, date, text, text, text) from public;

create function app.bid_deal_for(new gov_bids) returns void language plpgsql security definer set search_path = public as $$
begin
  perform app.crm_track_deal(new.business_id, 'bids', 'Bids',
    '[{"key":"found","name":"Found","probability":5},{"key":"bid_decision","name":"Bid or pass","probability":10},{"key":"preparing","name":"Preparing","probability":20},{"key":"submitted","name":"Submitted","probability":30},{"key":"awarded","name":"Awarded","probability":100,"terminal":"won"},{"key":"not_awarded","name":"Not awarded","probability":0,"terminal":"lost"}]'::jsonb,
    'gov_bid_id', new.id, new.user_id, new.title || ' (' || new.agency || ')', coalesce(new.award_value_cents, new.est_value_cents), (new.due_at at time zone 'America/Chicago')::date,
    case new.status when 'watching' then 'found' when 'preparing' then 'preparing' when 'submitted' then 'submitted' when 'awarded' then 'awarded' else 'not_awarded' end,
    case when new.status = 'awarded' then 'won' when new.status in ('not_awarded', 'no_bid', 'canceled') then 'lost' else 'open' end,
    case new.status when 'not_awarded' then 'Not awarded' when 'no_bid' then 'Decided not to bid' when 'canceled' then 'Solicitation canceled' end);
end $$;
revoke all on function app.bid_deal_for(gov_bids) from public;
create function app.bid_deal() returns trigger language plpgsql security definer set search_path = public as $$
begin perform app.bid_deal_for(new); return new; end $$;
revoke all on function app.bid_deal() from public;
create trigger gov_bid_deal after insert or update of title, agency, status, est_value_cents, award_value_cents, due_at on gov_bids for each row execute function app.bid_deal();

create function app.grant_deal_for(new grant_projects) returns void language plpgsql security definer set search_path = public as $$
begin
  perform app.crm_track_deal(new.business_id, 'grants', 'Grants',
    '[{"key":"found","name":"Found","probability":5},{"key":"eligibility","name":"Eligibility check","probability":10},{"key":"writing","name":"Writing","probability":20},{"key":"submitted","name":"Submitted","probability":30},{"key":"awarded","name":"Awarded","probability":100,"terminal":"won"},{"key":"declined","name":"Declined","probability":0,"terminal":"lost"}]'::jsonb,
    'grant_project_id', new.id, new.owner_user_id, new.name || coalesce(' (' || new.funder || ')', ''), case when new.pipeline = 'awarded' then coalesce(new.award_cents, new.ceiling_cents) else new.ceiling_cents end,
    (new.close_at at time zone 'America/Chicago')::date,
    case new.pipeline when 'researching' then 'found' when 'preparing' then 'writing' when 'submitted' then 'submitted' when 'awarded' then 'awarded' else 'declined' end,
    case when new.pipeline = 'awarded' then 'won' when new.pipeline in ('declined', 'withdrawn') then 'lost' else 'open' end,
    case new.pipeline when 'declined' then 'Declined by the funder' when 'withdrawn' then 'Withdrawn' end);
end $$;
revoke all on function app.grant_deal_for(grant_projects) from public;
create function app.grant_deal() returns trigger language plpgsql security definer set search_path = public as $$
begin perform app.grant_deal_for(new); return new; end $$;
revoke all on function app.grant_deal() from public;
create trigger grant_project_deal after insert or update of name, funder, pipeline, ceiling_cents, award_cents, close_at on grant_projects for each row execute function app.grant_deal();
-- Bids and grant projects made before this are added once.
select app.bid_deal_for(g) from gov_bids g order by g.created_at;
select app.grant_deal_for(g) from grant_projects g order by g.created_at;
select app.grant_runtime();
