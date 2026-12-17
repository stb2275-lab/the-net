-- RR-62 (V8 0047): poll totals. Row security on poll_votes shows a reader only their own ballot (or every ballot to the author), so totals were wrong
-- for everyone else. Totals now come through a definer that answers only for posts the caller may read, under the same rule as posts_read. Ballots stay private.
create function app.poll_totals(ids uuid[]) returns table(option_id uuid, votes int) language sql stable security definer set search_path = public as $f$
  select o.id, (select count(*)::int from poll_votes v where v.option_id = o.id and v.post_id = p.id)
  from poll_options o join posts p on p.id = o.post_id
  where p.id = any(ids) and (app.cur_assoc() is null or p.association_id = app.cur_assoc())
    and (p.author_user_id = app.uid() or app.has_perm('content.moderate') or
      (p.status = 'published' and (p.visibility = 'public' or app.active_member()) and not app.blocked_between(app.uid(), p.author_user_id)
        and (p.visibility = 'members' or not app.control('publishing.public_paused'))))
$f$;
select app.grant_runtime();
