-- RR-136 (C21-0157 social profile directory; matching member app R-136): one row per member business in good standing that lists social
-- links, with the owner's name, area and industry. Same audience as the member list (app.member_people). Social links are https only
-- (0100); the API keeps only links on each platform's own host.
create function app.member_social_profiles() returns table(business_id uuid, business_name text, business_slug text, person text, city text, region text, industry text,
  social_links text[], website text)
language sql stable security definer set search_path = public as $$
  select b.id, b.display_name, b.slug,
    (select p.display_name from business_members bm join public_people p on p.id = bm.user_id where bm.business_id = b.id and bm.role = 'owner' and bm.status = 'active' order by bm.added_at limit 1),
    b.city, b.region, i.name_en, b.social_links, b.website
  from businesses b
  join memberships m on m.business_id = b.id and m.status in ('active','past_due','grace')
  left join industries i on i.id = b.primary_industry_id
  where b.status = 'active' and b.association_id = app.cur_assoc() and cardinality(b.social_links) > 0
    and (app.active_member() or app.has_perm('members.read') or app.has_perm('board.manage') or app.has_perm('awards.manage') or app.has_perm('committees.manage'))
  order by b.display_name $$;
revoke all on function app.member_social_profiles() from public;
select app.grant_runtime();
