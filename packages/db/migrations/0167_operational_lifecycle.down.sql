delete from notification_event_defaults where event_key in ('membership.status','privacy.export_expired');
create or replace function app.notify(u uuid, ev text, ttl text, bdy text, lnk text, dat jsonb, dk text) returns uuid language plpgsql security definer set search_path=public as $$
declare nid uuid;
begin
 if app.pref(u,ev,'in_app')='off' and app.pref(u,ev,'push')='off' and app.pref(u,ev,'email')='off' then return null; end if;
 insert into notifications(user_id,event_key,title,body,link,data,dedupe_key) values(u,ev,ttl,bdy,lnk,coalesce(dat,'{}'),dk)
 on conflict(user_id,dedupe_key) do nothing returning id into nid;
 if nid is not null then perform app.queue_notification_delivery(nid); end if;
 return nid;
end $$;
drop function app.crm_outbound_readiness(uuid);
drop table outbound_readiness;
drop table notification_digest_items;
drop table scheduled_action_receipts;
select app.grant_runtime();
