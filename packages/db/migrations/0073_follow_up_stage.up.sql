-- RR-76 (S25-0443): the default sales pipeline has a Follow-up required stage. Sales pipelines made before this get the stage
-- placed before their won and lost stages; a pipeline that already has a follow_up stage is left as it is.
update crm_pipelines p set stages = (
    select coalesce(jsonb_agg(s order by o) filter (where s->>'terminal' is null), '[]'::jsonb)
      || jsonb_build_array(jsonb_build_object('key', 'follow_up', 'name', 'Follow-up required', 'probability', 30))
      || coalesce(jsonb_agg(s order by o) filter (where s->>'terminal' is not null), '[]'::jsonb)
    from jsonb_array_elements(p.stages) with ordinality as e(s, o))
  where p.kind = 'sales' and not exists (select 1 from jsonb_array_elements(p.stages) s where s->>'key' = 'follow_up');
select app.grant_runtime();
