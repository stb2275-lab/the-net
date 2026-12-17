drop trigger if exists referral_deal on referrals;
drop function if exists app.referral_deal_trg();
drop function if exists app.referral_deal_for(referrals);
alter table crm_opportunities drop column if exists tracked_referral_id;
create or replace function app.grant_runtime() returns void language plpgsql as $g$
begin
  if exists (select 1 from pg_roles where rolname = 'thenet_app') then
    execute 'grant usage on schema app to thenet_app';
    execute 'grant execute on all functions in schema app to thenet_app';
    execute 'grant select, insert, update, delete on all tables in schema public to thenet_app';
    execute 'grant usage, select on all sequences in schema public to thenet_app';
    execute 'revoke update, delete on audit_log from thenet_app';
    execute 'revoke update, delete on consent_records from thenet_app';
    execute 'revoke all on schema_migrations from thenet_app';
  end if;
end $g$;
select app.grant_runtime();
