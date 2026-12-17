-- RR-88 (S25-0259): a referral sent to a member business opens a deal in that business's CRM (Referrals pipeline, source referral).
-- The deal follows the referral: its stage, the estimated value, the prospect contact once accepted, and won (closed as business)
-- or lost (declined with the reason, lost, or withdrawn). One deal per referral. Introductions already open a deal (RR-04).
alter table crm_opportunities add column tracked_referral_id uuid unique references referrals(id) on delete set null;

create function app.referral_deal_for(r referrals) returns void language plpgsql security definer set search_path = public as $$
declare pid uuid; st jsonb; sk text; prob int; oid uuid; owner_id uuid; dstatus text; dloss text; from_name text;
begin
  select id, stages into pid, st from crm_pipelines where business_id = r.receiving_business_id and kind = 'custom' and name = 'Referrals' and archived_at is null order by created_at limit 1;
  if pid is null then
    insert into crm_pipelines(business_id, kind, name, stages) values (r.receiving_business_id, 'custom', 'Referrals',
      '[{"key":"received","name":"Received","probability":10},{"key":"accepted","name":"Accepted","probability":20},{"key":"contact_established","name":"Contact made","probability":30},{"key":"opportunity_qualified","name":"Qualified","probability":40},{"key":"meeting_scheduled","name":"Meeting set","probability":50},{"key":"proposal_submitted","name":"Proposal sent","probability":60},{"key":"closed_business","name":"Closed as business","probability":100,"terminal":"won"},{"key":"not_closed","name":"Did not close","probability":0,"terminal":"lost"}]'::jsonb)
      returning id, stages into pid, st;
  end if;
  dstatus := case when r.stage in ('contract_executed', 'payment_received', 'completed') then 'won' when r.stage in ('declined', 'lost', 'withdrawn') then 'lost' else 'open' end;
  dloss := case r.stage when 'declined' then left('Declined: ' || coalesce(r.decline_reason, 'no reason given'), 300) when 'lost' then 'Lost' when 'withdrawn' then 'Withdrawn by the referring member' end;
  sk := case when dstatus = 'won' then 'closed_business' when dstatus = 'lost' then 'not_closed' when r.stage = 'submitted' then 'received' else r.stage end;
  select (x->>'probability')::int into prob from jsonb_array_elements(st) x where x->>'key' = sk;
  if prob is null then
    -- A pipeline the business edited: its first open, won or lost stage.
    select x->>'key', (x->>'probability')::int into sk, prob from jsonb_array_elements(st) with ordinality e(x, n)
      where case dstatus when 'won' then x->>'terminal' = 'won' when 'lost' then x->>'terminal' = 'lost' else x->>'terminal' is null end order by n limit 1;
  end if;
  select display_name into from_name from businesses where id = r.referring_business_id;
  select id into oid from crm_opportunities where tracked_referral_id = r.id;
  if oid is null then
    select user_id into owner_id from business_members where business_id = r.receiving_business_id and role = 'owner' and status = 'active' order by user_id limit 1;
    if owner_id is null then return; end if;
    insert into crm_opportunities(business_id, pipeline_id, stage_key, name, contact_id, value_cents, probability, expected_close, owner_user_id, status, loss_reason,
      won_at, lost_at, source, referral_id, tracked_referral_id, created_by)
    values (r.receiving_business_id, pid, sk, left(r.referral_no || ': ' || r.prospect_label || ' (from ' || from_name || ')', 200), r.receiver_crm_contact_id, r.estimated_value_cents,
      prob, r.follow_up_date, owner_id, dstatus, dloss, case when dstatus = 'won' then now() end, case when dstatus = 'lost' then now() end, 'referral', r.id, r.id, owner_id);
  else
    update crm_opportunities set stage_key = coalesce(sk, stage_key), probability = coalesce(prob, probability), value_cents = r.estimated_value_cents,
      contact_id = coalesce(r.receiver_crm_contact_id, contact_id), status = dstatus, loss_reason = dloss,
      won_at = case when dstatus = 'won' then coalesce(won_at, now()) end, lost_at = case when dstatus = 'lost' then coalesce(lost_at, now()) end, updated_at = now()
      where id = oid;
  end if;
end $$;
revoke all on function app.referral_deal_for(referrals) from public;

create function app.referral_deal_trg() returns trigger language plpgsql security definer set search_path = public as $$
begin perform app.referral_deal_for(new); return new; end $$;
create trigger referral_deal after insert or update of stage, receiver_crm_contact_id, estimated_value_cents on referrals for each row execute function app.referral_deal_trg();

-- Verifier note of 17 December 2026 19:37 UTC: grant_runtime gave the app role execute on every app function, so the deal helpers
-- that write into any business's CRM were callable directly. Only the triggers (which run as the owner) may use them now.
create or replace function app.grant_runtime() returns void language plpgsql as $g$
declare f text;
begin
  if exists (select 1 from pg_roles where rolname = 'thenet_app') then
    execute 'grant usage on schema app to thenet_app';
    execute 'grant execute on all functions in schema app to thenet_app';
    execute 'grant select, insert, update, delete on all tables in schema public to thenet_app';
    execute 'grant usage, select on all sequences in schema public to thenet_app';
    execute 'revoke update, delete on audit_log from thenet_app';
    execute 'revoke update, delete on consent_records from thenet_app';
    execute 'revoke all on schema_migrations from thenet_app';
    for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'app' and p.proname in ('crm_track_deal', 'bid_deal_for', 'grant_deal_for', 'referral_deal_for') loop
      execute 'revoke execute on function ' || f || ' from thenet_app, public';
    end loop;
  end if;
end $g$;

-- Open referrals already sent get their deal now.
select app.referral_deal_for(r) from referrals r;
select app.grant_runtime();
