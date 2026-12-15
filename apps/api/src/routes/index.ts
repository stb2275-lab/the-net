import { associationRoutes, platformRoutes } from './v1/associations.js';
import type { FastifyInstance } from 'fastify';
import { authRoutes } from './v1/auth.js';
import { businessRoutes } from './v1/businesses.js';
import { membershipRoutes } from './v1/membership.js';
import { adminRoutes } from './v1/admin.js';
import { metaRoutes } from './v1/meta.js';
import { referralRoutes } from './v1/referrals.js';
import { networkRoutes } from './v1/network.js';
import { mediaRoutes } from './v1/media.js';
import { pageRoutes } from './v1/pages.js';
import { listingRoutes } from './v1/listings.js';
import { socialRoutes } from './v1/social.js';
import { messageRoutes } from './v1/messages.js';
import { moderationRoutes } from './v1/moderation.js';
import { eventRoutes } from './v1/events.js';
import { streamRoutes } from './v1/stream.js';
import { notificationRoutes } from './v1/notifications.js';
import { crmRoutes, linkRoutes } from './v1/crm.js';
import { crmPublicRoutes, platformWebhookRoutes, workflowRoutes } from './v1/workflows.js';

export async function registerRoutes(app: FastifyInstance) {
  await app.register(async v1 => {
    await v1.register(metaRoutes);
    await v1.register(streamRoutes);
    await v1.register(authRoutes, { prefix: '/auth' });
    await v1.register(businessRoutes, { prefix: '/businesses' });
    await v1.register(membershipRoutes, { prefix: '/membership' });
    await v1.register(adminRoutes, { prefix: '/admin' });
    await v1.register(mediaRoutes, { prefix: '/media' });
    await v1.register(pageRoutes, { prefix: '/pages' });
    await v1.register(listingRoutes, { prefix: '/listings' });
    await v1.register(socialRoutes, { prefix: '/social' });
    await v1.register(messageRoutes, { prefix: '/messages' });
    await v1.register(moderationRoutes, { prefix: '/moderation' });
    await v1.register(eventRoutes, { prefix: '/events' });
    await v1.register(notificationRoutes, { prefix: '/notifications' });
    await v1.register(associationRoutes, { prefix: '/associations' });
    await v1.register(platformRoutes, { prefix: '/platform' });
    await v1.register(crmRoutes, { prefix: '/crm' });
    await v1.register(linkRoutes, { prefix: '/l' });
    await v1.register(workflowRoutes, { prefix: '/crm' });
    await v1.register(platformWebhookRoutes, { prefix: '/platform' });
    await v1.register(crmPublicRoutes, { prefix: '/crm-public' });
    await v1.register(referralRoutes, { prefix: '/referrals' });
    await v1.register(networkRoutes, { prefix: '/network' });
  }, { prefix: '/v1' });
}
