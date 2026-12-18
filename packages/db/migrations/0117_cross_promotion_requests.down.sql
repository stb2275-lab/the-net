drop table if exists cross_promotions;
delete from notification_event_defaults where event_key = 'crosspromo.request';
