-- The stage is removed only from pipelines with no deal in it.
update crm_pipelines p set stages = (select jsonb_agg(s order by o) from jsonb_array_elements(p.stages) with ordinality as e(s, o) where s->>'key' <> 'follow_up')
  where p.kind = 'sales' and not exists (select 1 from crm_opportunities o where o.pipeline_id = p.id and o.stage_key = 'follow_up');
