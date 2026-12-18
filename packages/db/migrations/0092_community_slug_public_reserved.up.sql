-- RR-105 (verifier note on RR-100): the community address name 'public' is taken by the public communities list (/v1/communities/public),
-- so the database refuses it too, not only the API.
alter table industry_communities add constraint industry_communities_slug_not_public check (slug <> 'public');

select app.grant_runtime();
