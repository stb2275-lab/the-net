-- RR-110 (PROMPT 18 S25-0609): one visual publishing calendar for administrators across the network: Spotlight of the Month features
-- (publication and end), events (start), sponsor ad campaigns (start and end), and scheduled or published posts that are promotions or
-- public announcements. Row security keeps other businesses' scheduled posts from an administrator, so this definer function reads them for
-- administrators who hold spotlight.manage, events.manage, sponsors.manage or association.manage, and returns titles, times and statuses only.
create function app.network_calendar(from_ts timestamptz, to_ts timestamptz) returns table (
  type text, id uuid, at timestamptz, end_at timestamptz, marker text, status text, title text, business text, slot text
) language sql stable security definer set search_path = public as $$
  with ok as (select app.has_perm('spotlight.manage') or app.has_perm('events.manage') or app.has_perm('sponsors.manage') or app.has_perm('association.manage') as yes)
  select x.* from (
    select 'spotlight'::text, f.id, f.publish_at, f.expires_at, 'start'::text, f.status, f.headline, b.display_name, null::text
      from spotlight_features f join businesses b on b.id = f.business_id
      where f.association_id = app.cur_assoc() and f.publish_at >= from_ts and f.publish_at < to_ts and f.status in ('pending_approval', 'scheduled', 'published', 'expired', 'archived')
    union all
    select 'spotlight', f.id, f.expires_at, null, 'end', f.status, f.headline, b.display_name, null
      from spotlight_features f join businesses b on b.id = f.business_id
      where f.association_id = app.cur_assoc() and f.expires_at >= from_ts and f.expires_at < to_ts and f.status in ('scheduled', 'published', 'expired', 'archived')
    union all
    select 'event', e.id, e.starts_at, e.ends_at, 'start', e.status, e.title, b.display_name, null
      from events e join businesses b on b.id = e.organizer_business_id
      where e.association_id = app.cur_assoc() and e.starts_at >= from_ts and e.starts_at < to_ts and e.status in ('pending_approval', 'published', 'completed')
    union all
    select 'campaign', a.id, (a.starts_on::timestamp at time zone 'America/Chicago'), (a.ends_on::timestamp at time zone 'America/Chicago'), 'start', a.status, a.headline, coalesce(b.display_name, a.sponsor_name), a.slot
      from ad_placements a left join businesses b on b.id = a.business_id
      where a.association_id = app.cur_assoc() and (a.starts_on::timestamp at time zone 'America/Chicago') >= from_ts and (a.starts_on::timestamp at time zone 'America/Chicago') < to_ts and a.status in ('pending', 'approved', 'paused', 'ended')
    union all
    select 'campaign', a.id, (a.ends_on::timestamp at time zone 'America/Chicago'), null, 'end', a.status, a.headline, coalesce(b.display_name, a.sponsor_name), a.slot
      from ad_placements a left join businesses b on b.id = a.business_id
      where a.association_id = app.cur_assoc() and (a.ends_on::timestamp at time zone 'America/Chicago') >= from_ts and (a.ends_on::timestamp at time zone 'America/Chicago') < to_ts and a.ends_on > a.starts_on and a.status in ('approved', 'paused', 'ended')
    union all
    select 'post', p.id, coalesce(p.scheduled_at, p.published_at), null, 'start', p.status, left(p.body, 120), b.display_name, p.kind
      from posts p join businesses b on b.id = p.business_id
      where p.association_id = app.cur_assoc() and p.status in ('scheduled', 'published') and coalesce(p.scheduled_at, p.published_at) >= from_ts and coalesce(p.scheduled_at, p.published_at) < to_ts
        and (p.kind = 'promotion' or (p.kind = 'announcement' and p.visibility = 'public'))
  ) x, ok where ok.yes
  order by 3, 1, 7;
$$;

select app.grant_runtime();
