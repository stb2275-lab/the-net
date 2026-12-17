-- RR-69 attempt 2: CRM workflow notices used /crm/contacts/<id>, which the website never had.
-- Point them at the CRM page searched for that contact (email, else name), or the CRM itself when the contact is gone.
update notifications n set link = coalesce(
    (select '/portal/crm?q=' || replace(replace(replace(coalesce(nullif(c.email::text, ''), trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), '%', '%25'), '+', '%2B'), ' ', '%20')
       from crm_contacts c where c.id::text = substring(n.link from '^/crm/contacts/([0-9a-fA-F-]{36})')
         and coalesce(nullif(c.email::text, ''), nullif(trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')), '')) is not null),
    '/portal/crm')
  where n.link like '/crm/contacts/%';
select app.grant_runtime();
