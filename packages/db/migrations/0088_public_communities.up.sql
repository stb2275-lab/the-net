-- RR-100 (PROMPT 23: S25-0777, S25-0792, S25-0794, S25-0795): visitors see the active industry communities and their open government
-- bids and grants. Only names, descriptions, industries, member counts and the public details of each opportunity are returned:
-- no member names, no moderator names.
create function app.public_communities() returns table (id uuid, slug text, name text, description text, industries text[], members int)
language sql stable security definer set search_path = public as $$
  select c.id, c.slug, c.name, c.description,
    coalesce((select array_agg(i.name_en order by i.name_en) from industry_community_industries x join industries i on i.id = x.industry_id where x.community_id = c.id), '{}'),
    (select count(*)::int from industry_community_members m where m.community_id = c.id)
  from industry_communities c where c.status = 'active' and c.association_id = app.cur_assoc() order by c.name
$$;
create function app.public_community_opportunities(k text) returns table (id uuid, community text, community_slug text, title text, issuer text, level text, number text,
  source_url text, due_at timestamptz, est_value_cents bigint, summary text, source_checked_at timestamptz)
language sql stable security definer set search_path = public as $$
  select o.id, c.name, c.slug, o.title, o.issuer, o.level, o.number, o.source_url, o.due_at, o.est_value_cents, o.summary, o.source_checked_at
  from community_opportunities o join industry_communities c on c.id = o.community_id
  where o.kind = k and o.status = 'open' and c.status = 'active' and c.association_id = app.cur_assoc() and (o.due_at is null or o.due_at > now())
  order by o.due_at nulls last, o.created_at desc limit 200
$$;
revoke all on function app.public_communities() from public;
revoke all on function app.public_community_opportunities(text) from public;
select app.grant_runtime();
