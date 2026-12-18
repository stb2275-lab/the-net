-- RR-117 (C21-0134, C21-0139; matching member app R-122): social links on a business profile, the counts behind each member's invitation
-- link, and the office's onboarding view of active members.
create function app.all_https(xs text[]) returns boolean language sql immutable as $$
  select coalesce(bool_and(x ~ '^https://[^\s]+$' and length(x) <= 300), true) from unnest(xs) x $$;
alter table businesses add column social_links text[] not null default '{}' check (cardinality(social_links) <= 8 and app.all_https(social_links));

-- Applications that came in through a member's own invitation link, and how many of them were approved. Only people on that business see it.
create function app.link_applications(b uuid) returns table (applications int, approved int) language sql stable security definer set search_path = public as $$
  select count(*)::int, count(*) filter (where status = 'approved')::int from membership_applications
  where referred_by_business_id = b and referral_source = 'link' and app.biz_role(b) is not null $$;

-- The office's onboarding view: each active member with its approval date, the five steps anyone can see on THE NET (profile, logo or
-- photo, social links, first post, community), and who invited them. Event sign-ups, CRM contacts and invitations stay private and are not
-- read here. Needs members.read.
create function app.onboarding_overview() returns table (business_id uuid, name text, slug text, approved_at timestamptz, profile boolean, logo boolean,
  social boolean, first_post boolean, community boolean, invited_by text) language plpgsql stable security definer set search_path = public as $$
begin
  if not app.has_perm('members.read') then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  with m as (
    select b.*, (select bm.user_id from business_members bm where bm.business_id = b.id and bm.role = 'owner' and bm.status = 'active' order by bm.added_at limit 1) as owner_id
    from businesses b join memberships ms on ms.business_id = b.id
    where b.association_id = app.cur_assoc() and ms.status in ('active', 'grace', 'past_due'))
  select m.id, m.display_name, m.slug,
    (select max(a.reviewed_at) from membership_applications a where a.business_id = m.id and a.status = 'approved'),
    (coalesce(trim(m.display_name), '') <> '' and m.primary_industry_id is not null and coalesce(trim(m.services_text), '') <> ''
      and (coalesce(trim(m.city), '') <> '' or coalesce(trim(m.service_area), '') <> '') and coalesce(trim(u.display_name), '') <> ''),
    (m.logo_asset_id is not null or u.avatar_asset_id is not null),
    cardinality(m.social_links) > 0,
    exists (select 1 from posts p where p.status = 'published' and (p.business_id = m.id or p.author_user_id = m.owner_id)),
    exists (select 1 from industry_community_members cm where cm.user_id = m.owner_id),
    coalesce((select r.display_name from membership_applications a join businesses r on r.id = a.referred_by_business_id where a.business_id = m.id and a.status = 'approved'
      order by a.reviewed_at desc limit 1), (select r.display_name from member_referral_credits c join businesses r on r.id = c.referrer_business_id where c.new_business_id = m.id and c.revoked_at is null))
  from m left join users u on u.id = m.owner_id;
end $$;

select app.grant_runtime();
