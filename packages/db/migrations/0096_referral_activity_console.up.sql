-- RR-111 (PROMPT 18 S25-0600): central referral activity for administrators. Row security shows a referral only to the two businesses in it,
-- so this definer function reads referrals across the network for administrators holding members.read. It returns the referral number,
-- the two businesses, stage, source, dates and estimated value. It never returns the prospect's name, contact details or the summary.
-- A confidential referral is returned without the two business names. A business without a public page has no slug, so no link is made.
create function app.referral_activity(from_ts timestamptz, to_ts timestamptz, stale_days int) returns table (
  id uuid, referral_no text, created_at timestamptz, stage text, stage_changed_at timestamptz, source text,
  from_name text, from_slug text, to_name text, to_slug text, estimated_value_cents bigint, follow_up_date date, confidential boolean,
  in_range boolean, stale boolean
) language sql stable security definer set search_path = public as $$
  select r.id, r.referral_no, r.created_at, r.stage, r.stage_changed_at, r.source,
    case when r.confidential then null else fb.display_name end, case when r.confidential or not app.biz_listed(fb.id) then null else fb.slug end,
    case when r.confidential then null else tb.display_name end, case when r.confidential or not app.biz_listed(tb.id) then null else tb.slug end,
    r.estimated_value_cents, r.follow_up_date, r.confidential,
    r.created_at >= from_ts and r.created_at < to_ts,
    r.stage not in ('completed', 'declined', 'lost', 'withdrawn') and r.stage_changed_at < now() - make_interval(days => stale_days)
  from referrals r join businesses fb on fb.id = r.referring_business_id join businesses tb on tb.id = r.receiving_business_id
  where app.has_perm('members.read') and r.association_id = app.cur_assoc()
    and ((r.created_at >= from_ts and r.created_at < to_ts)
      or (r.stage not in ('completed', 'declined', 'lost', 'withdrawn') and r.stage_changed_at < now() - make_interval(days => stale_days)))
$$;

select app.grant_runtime();
