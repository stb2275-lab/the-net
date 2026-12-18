-- RR-103 (S25-0599, S25-0602, S25-0603): one place for administrators to manage industry communities and the government bids and
-- grant opportunities posted in them. The counts cross member rows that row security hides from an administrator (topics, replies,
-- bidding portals and grant leads of other businesses), so they come from definer functions that check the permission first and
-- return counts and names only, never the members' own bid or grant records.
create function app.community_admin_overview() returns table (
  id uuid, slug text, name text, status text, created_at timestamptz, members int, moderators text[], sponsors int,
  topics int, locked_topics int, removed_topics int, removed_replies int, resources int,
  open_bids int, open_grants int, unchecked_sources int, last_activity timestamptz
) language sql stable security definer set search_path = public as $$
  select c.id, c.slug, c.name, c.status, c.created_at,
    (select count(*)::int from industry_community_members m where m.community_id = c.id),
    coalesce((select array_agg(u.display_name order by u.display_name) from industry_community_moderators m join users u on u.id = m.user_id where m.community_id = c.id), '{}'),
    (select count(*)::int from industry_community_sponsors s where s.community_id = c.id),
    (select count(*)::int from discussions d where d.community_id = c.id and d.removed_at is null),
    (select count(*)::int from discussions d where d.community_id = c.id and d.removed_at is null and d.locked),
    (select count(*)::int from discussions d where d.community_id = c.id and d.removed_at is not null),
    (select count(*)::int from discussion_replies r join discussions d on d.id = r.discussion_id where d.community_id = c.id and r.removed_at is not null),
    (select count(*)::int from resources r where r.community_id = c.id),
    (select count(*)::int from community_opportunities o where o.community_id = c.id and o.kind = 'bid' and o.status = 'open'),
    (select count(*)::int from community_opportunities o where o.community_id = c.id and o.kind = 'grant' and o.status = 'open'),
    (select count(*)::int from community_opportunities o where o.community_id = c.id and o.status = 'open' and (o.source_checked_at is null or o.source_checked_at < now() - interval '30 days')),
    greatest((select max(coalesce(d.last_reply_at, d.created_at)) from discussions d where d.community_id = c.id),
             (select max(o.created_at) from community_opportunities o where o.community_id = c.id),
             (select max(m.joined_at) from industry_community_members m where m.community_id = c.id))
  from industry_communities c
  where c.association_id = app.cur_assoc() and app.has_perm('communities.manage')
  order by c.status, c.name;
$$;

create function app.community_opportunity_admin(k text) returns table (
  id uuid, community_id uuid, community text, community_slug text, kind text, title text, issuer text, level text, number text, source_url text,
  due_at timestamptz, est_value_cents bigint, status text, source_checked_at timestamptz, checked_by text, posted_by text, created_at timestamptz, tracked int
) language sql stable security definer set search_path = public as $$
  select o.id, c.id, c.name, c.slug, o.kind, o.title, o.issuer, o.level, o.number, o.source_url, o.due_at, o.est_value_cents::bigint, o.status, o.source_checked_at,
    cu.display_name, pu.display_name, o.created_at,
    case when o.kind = 'bid' then (select count(*)::int from gov_bids b where b.community_opportunity_id = o.id)
         else (select count(*)::int from grant_leads g where g.origin = 'manual' and g.external_id = 'community-' || o.id::text) end
  from community_opportunities o join industry_communities c on c.id = o.community_id
  left join users cu on cu.id = o.source_checked_by left join users pu on pu.id = o.posted_by
  where c.association_id = app.cur_assoc() and o.kind = k and app.has_perm('communities.manage')
  order by case o.status when 'open' then 0 else 1 end, o.due_at nulls last, o.created_at desc;
$$;

select app.grant_runtime();
