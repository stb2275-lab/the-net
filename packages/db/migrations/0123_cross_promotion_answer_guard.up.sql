-- RR-146 (verifier note on RR-139): the partner may change only the answer on a cross-promotion request. The row rule lets the partner's
-- owner or manager update the row; this trigger keeps every other column as sent, allows only requested -> accepted or declined, once,
-- and records the person answering as the signed-in user.
create function app.cross_promotion_answer_guard() returns trigger language plpgsql as $$
begin
  if (new.id, new.association_id, new.campaign_id, new.from_business_id, new.to_business_id, new.campaign_name, new.goal, new.starts_on, new.ends_on, new.link, new.sent_by, new.sent_at)
     is distinct from (old.id, old.association_id, old.campaign_id, old.from_business_id, old.to_business_id, old.campaign_name, old.goal, old.starts_on, old.ends_on, old.link, old.sent_by, old.sent_at) then
    raise exception 'only the answer can change' using errcode = '42501';
  end if;
  if old.status <> 'requested' or new.status not in ('accepted', 'declined') then
    raise exception 'already answered' using errcode = '42501';
  end if;
  if new.answered_by is distinct from app.uid() or new.answered_at is null then
    raise exception 'answer must be recorded as the signed-in user' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger cross_promotion_answer_guard before update on cross_promotions for each row execute function app.cross_promotion_answer_guard();
select app.grant_runtime();
