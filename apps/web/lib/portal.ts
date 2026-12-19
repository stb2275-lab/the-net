import 'server-only';
import { redirect } from 'next/navigation';
import { currentUser } from './api';

/** Every portal page starts here: signed-in members only, with the business they act for. */
export async function portalContext(next = '/portal') {
  const me = await currentUser();
  if (!me) redirect(`/login?next=${encodeURIComponent(next)}`);
  const biz = me.businesses[0] ?? null;
  return { me, biz, firstName: me.user.displayName.split(/\s+/)[0] ?? me.user.displayName };
}

/** Member businesses for pickers: id and name, the member's own business left out. */
export async function directory(excludeId?: string | null) {
  const { api } = await import('./api');
  const r = await api<{ businesses: { id: string; name: string }[] }>('/v1/businesses?limit=50');
  return r.ok ? r.data.businesses.filter(b => b.id !== excludeId).map(b => [b.id, b.name] as [string, string]) : [];
}
/** True when the business shows in the public directory and at /m/slug: its membership is active, past due or in grace (app.biz_listed). */
export function bizListed(biz: { membershipStatus?: string | null } | null) {
  return !!biz && ['active', 'past_due', 'grace'].includes(biz.membershipStatus ?? '');
}
export type SP = Promise<{ tab?: string; err?: string; ok?: string; id?: string; q?: string; to?: string; feed?: string; fq?: string; imp?: string; month?: string; report?: string; cat?: string }>;

/** Active members for people pickers: user id and "Name, Business". */
export async function people() {
  const { api } = await import('./api');
  const r = await api<{ members: { userId: string; name: string; business: string }[] }>('/v1/classroom/members');
  if (!r.ok) return [];
  const seen = new Set<string>();
  return r.data.members.filter(m => !seen.has(m.userId) && seen.add(m.userId)).map(m => [m.userId, `${m.name}, ${m.business}`] as [string, string]);
}
