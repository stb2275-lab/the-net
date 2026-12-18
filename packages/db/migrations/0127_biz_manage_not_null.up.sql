-- RR-155 (verifier finding W-06): app.biz_manage returned null, not false, for a caller with no role in the business, so a definer
-- guard written as "if not (app.biz_manage(b) or ...)" skipped its raise (app.sponsor_month_report in 0122 and app.save_card_exchange in
-- 0042). It now returns false. Row rules and API checks already treated null as not allowed, so they behave the same.
create or replace function app.biz_manage(b uuid) returns boolean language sql stable as $$ select coalesce(app.biz_role(b) in ('owner','manager'), false) $$;
select app.grant_runtime();
