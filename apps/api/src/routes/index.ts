import type { FastifyInstance } from 'fastify';
import { authRoutes } from './v1/auth.js';
import { businessRoutes } from './v1/businesses.js';
import { membershipRoutes } from './v1/membership.js';
import { adminRoutes } from './v1/admin.js';
import { metaRoutes } from './v1/meta.js';

export async function registerRoutes(app: FastifyInstance) {
  await app.register(async v1 => {
    await v1.register(metaRoutes);
    await v1.register(authRoutes, { prefix: '/auth' });
    await v1.register(businessRoutes, { prefix: '/businesses' });
    await v1.register(membershipRoutes, { prefix: '/membership' });
    await v1.register(adminRoutes, { prefix: '/admin' });
  }, { prefix: '/v1' });
}
