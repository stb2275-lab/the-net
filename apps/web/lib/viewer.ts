import { currentUser } from './api';

// Steven, 19 December 2026 (03:07 UTC): visitors who have not paid can look around, but only a little, so they want to come inside.
// Full access: a business in good standing (active, grace or past due) or a network administrator.
export const PREVIEW = { members: 8, posts: 5, listings: 6 } as const;
export async function fullAccess() {
  const me = await currentUser();
  if (!me) return false;
  return me.adminRoles.length > 0 || me.businesses.some(b => ['active', 'grace', 'past_due'].includes(b.membershipStatus ?? ''));
}
