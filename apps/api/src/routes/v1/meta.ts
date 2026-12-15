import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

export const metaRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/industries', { schema: { tags: ['meta'], querystring: z.object({ locale: z.enum(['en', 'es']).default('en') }) } }, async (req) => {
    const r = await app.db.tx(req.ctx(), t => t.query('select id, slug, name_en, name_es, parent_id from industries order by parent_id nulls first, sort, name_en'));
    return { industries: r.rows.map(i => ({ id: i.id, slug: i.slug, parentId: i.parent_id, name: req.query.locale === 'es' ? i.name_es : i.name_en })) };
  });
};
