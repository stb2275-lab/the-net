-- Business given to other members (Steven 2026-12-16: show business-to-business revenue generated inside THE NET, not payments).
-- The buying member sees only totals of deals other members reported selling to it, never the deals themselves.
create or replace function app.b2b_given(b uuid, d1 date, d2 date, commercial text[])
returns table(currency text, revenue_cents bigint, confirmed_cents bigint, deals int, member_businesses int)
language sql stable security definer set search_path = public as $$
  with d as (
    select t.*, greatest(t.contract_cents, t.invoiced_cents, greatest(0, coalesce((select sum(case when p.kind = 'payment' then p.amount_cents else -p.amount_cents end) from econ_payments p where p.tx_id = t.id), 0))) val,
      coalesce(t.verification in ('mutual','corrected') or t.admin_status = 'payver', false) conf
    from econ_transactions t
    where app.in_biz(b) and t.association_id = app.cur_assoc() and t.counterparty_business_id = b and t.occurred_on between d1 and d2
      and t.lifecycle in ('contract','invoiced','partial','collected','completed') and t.verification not in ('disputed','declined') and t.class = any(commercial))
  select currency, sum(val)::bigint,
    sum(case when not conf then 0 when verification = 'corrected' and counterparty_amount_cents is not null and admin_status is distinct from 'payver' then least(val, counterparty_amount_cents) else val end)::bigint,
    count(*)::int, count(distinct business_id)::int
  from d group by currency $$;
select app.grant_runtime();
