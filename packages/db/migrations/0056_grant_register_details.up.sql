-- Grant Agent V4 register details (verifier notes on RR-46): measure denominator and collection frequency, indirect cost base and exclusions,
-- risk trigger, official form field map, document page limits and counts.
alter table grant_measures add column denominator text check (length(denominator) <= 200);
alter table grant_measures add column goal text check (length(goal) <= 500);
alter table grant_measures add column frequency text check (length(frequency) <= 80);
alter table grant_projects add column indirect_base text check (length(indirect_base) <= 300);
alter table grant_projects add column indirect_exclusions text check (length(indirect_exclusions) <= 1000);
alter table grant_risks add column trigger_text text check (length(trigger_text) <= 1000);
alter table grant_forms add column field_map jsonb not null default '[]'::jsonb check (jsonb_typeof(field_map) = 'array' and jsonb_array_length(field_map) <= 200);
alter table grant_documents add column page_limit integer check (page_limit > 0 and page_limit <= 10000);
alter table grant_documents add column valid_until date;
alter table grant_documents add column page_count integer check (page_count >= 0);
select app.grant_runtime();
