drop function if exists app.refunds_due();
drop function if exists app.application_payments(uuid[]);
drop function if exists app.record_refund(uuid, text);
drop function if exists app.application_refund_due(uuid, text);
drop function if exists app.activate_paid_application(uuid);
alter table membership_comp_history drop column if exists category;
alter table memberships drop column if exists comp_category;
drop trigger if exists application_paid_insert_guard on membership_applications;
drop trigger if exists application_paid_guard on membership_applications;
drop function if exists app.application_paid_insert_guard();
drop function if exists app.application_paid_guard();
alter table membership_applications drop column if exists pay_outside_note, drop column if exists paid_at, drop column if exists paid_payment_id, drop column if exists pay_interval, drop column if exists plan_id;
-- Rolling back never removes payment records: it stops if any application payment or refund status exists.
do $$ begin
  if exists (select 1 from payments where purpose = 'application' or status in ('refund_due','refunded')) then
    raise exception 'application payments exist; roll back by hand after review';
  end if;
end $$;
alter table payments drop column if exists refunded_by, drop column if exists refunded_at, drop column if exists refund_reference, drop column if exists refund_reason;
alter table payments drop constraint payments_status_check;
alter table payments add constraint payments_status_check check (status in ('created','open','paid','expired','failed'));
alter table payments drop constraint payments_purpose_check;
alter table payments add constraint payments_purpose_check check (purpose in ('dues','sponsorship','event'));
