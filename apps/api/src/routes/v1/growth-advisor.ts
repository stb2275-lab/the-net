import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireBizRole } from '../../lib/guard.js';
import { adviseBusiness } from '../../lib/growth-advisor.js';

// EI-16 Growth Advisor on Member-to-Member Revenue: findings from the business's own records, with evidence, actions and a plan for the week.
export const growthAdvisorRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/', { schema: { tags: ['growth-advisor'], querystring: z.object({ businessId: z.string().uuid() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ['owner', 'manager', 'sales_rep', 'assistant']);
      return adviseBusiness(t, req.query.businessId, a.userId);
    });
  });
};
