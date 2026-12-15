do $$ begin
  if exists (select 1 from econ_transactions) then raise exception 'Economic records exist. Export and remove them with authorization before rolling back.'; end if;
end $$;
delete from notification_event_defaults where event_key = 'econ.confirmation';
drop table if exists econ_public_stats, econ_cases, econ_confirmations, econ_events, econ_payments, econ_transactions;
drop function if exists app.econ_party(uuid);
drop function if exists app.econ_fingerprint_taken(text);
drop sequence if exists econ_tx_no_seq;
