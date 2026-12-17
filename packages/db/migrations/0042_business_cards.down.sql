delete from notification_event_defaults where event_key in ('card.exchange_requested', 'card.exchange_approved');
drop function if exists app.save_card_exchange(uuid);
drop function if exists app.card_view(text, uuid);
drop table if exists card_exchanges;
drop table if exists business_cards;
