alter table listings drop constraint listings_secondary_actions_on_site;
alter table listings drop constraint listings_primary_action_check;
alter table listings add constraint listings_primary_action_check check (primary_action in ('buy_now','request_quote','book_now','schedule_consultation','request_information','visit_website'));
alter table listings add constraint listings_check2 check (primary_action <> 'buy_now' or (pricing_mode = 'fixed' and kind in ('physical','digital','subscription')));
alter table listings add constraint listings_check3 check (primary_action <> 'visit_website' or external_url is not null);
