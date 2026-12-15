-- Member people list for pickers, the Members tab and the member map.
-- Returns only people with an active seat in an active member business of the current association.
create or replace function app.member_people() returns table(user_id uuid, display_name text, headline text, business_id uuid, business_name text, business_slug text, city text, region text, industry text)
language sql stable security definer set search_path = public as $$
  select p.id, p.display_name, p.headline, b.id, b.display_name, b.slug, b.city, b.region, i.name_en
  from business_members bm
  join businesses b on b.id = bm.business_id and b.status = 'active' and b.association_id = app.cur_assoc()
  join memberships m on m.business_id = b.id and m.status in ('active','past_due','grace')
  join public_people p on p.id = bm.user_id
  left join industries i on i.id = b.primary_industry_id
  where bm.status = 'active'
    and (app.active_member() or app.has_perm('members.read') or app.has_perm('board.manage') or app.has_perm('awards.manage') or app.has_perm('committees.manage'))
  order by p.display_name, b.display_name $$;
revoke all on function app.member_people() from public;
select app.grant_runtime();

-- Ribbon cuttings are their own event type, as in the member app.
alter table events drop constraint events_kind_check;
alter table events add constraint events_kind_check check (kind in ('networking','grand_opening','ribbon_cutting','product_launch','seminar','workshop','webinar','training','conference',
  'trade_show','community','member_appreciation','virtual_meeting','industry'));
