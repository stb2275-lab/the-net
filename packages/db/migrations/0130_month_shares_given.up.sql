-- RR-160 (LP-0022): shares given in a Central month, one row per share, by the giving business. Counted as on the Share Scoreboard:
-- recorded shares plus reposts and quotes of another member's published post. Returns business ids only, no links, reach or targets.
create function app.month_shares_given(m date) returns table(business_id uuid)
language sql stable security definer set search_path = public as $$
  select s.business_id from shares s
  where s.created_at >= (m::timestamp at time zone 'America/Chicago') and s.created_at < ((m + interval '1 month')::timestamp at time zone 'America/Chicago')
  union all
  select p.business_id from posts p join posts o on o.id = coalesce(p.repost_of, p.quote_of)
  where p.business_id is not null and o.business_id is not null and p.business_id <> o.business_id and p.status = 'published'
    and p.published_at >= (m::timestamp at time zone 'America/Chicago') and p.published_at < ((m + interval '1 month')::timestamp at time zone 'America/Chicago')
$$;
revoke all on function app.month_shares_given(date) from public;
select app.grant_runtime();
