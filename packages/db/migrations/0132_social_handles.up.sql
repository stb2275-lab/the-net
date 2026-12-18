-- RR-163 (LP-0042): four social handle fields on the business profile so members tag the right account when they share about each other.
-- Stored without the leading @. LinkedIn may be a company or profile path such as company/acme.
alter table businesses add column instagram_handle text check (instagram_handle ~ '^[A-Za-z0-9._]{1,30}$'),
  add column facebook_handle text check (facebook_handle ~ '^[A-Za-z0-9.]{1,50}$'),
  add column linkedin_handle text check (linkedin_handle ~ '^(company/|in/)?[A-Za-z0-9-]{2,100}$'),
  add column tiktok_handle text check (tiktok_handle ~ '^[A-Za-z0-9._]{2,24}$');
select app.grant_runtime();
