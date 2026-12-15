// The products a membership type can grant. Each product names the member tools it covers.
// When an association turns tier access on, a member can use a product only if their membership type lists it,
// except while a membership drive is running, when every active member has complete access.

export interface Product { key: string; label: string; match: (method: string, path: string) => boolean }

const under = (...prefixes: string[]) => (_m: string, p: string) => prefixes.some(x => p === x || p.startsWith(x + '/'));
const writes = (...prefixes: string[]) => (m: string, p: string) => m !== 'GET' && under(...prefixes)(m, p);

export const PRODUCTS: Product[] = [
  { key: 'messages', label: 'Private messages', match: under('/v1/messages') },
  { key: 'referrals', label: 'Referrals and Bring Three', match: under('/v1/referrals') },
  { key: 'network', label: 'One-to-ones, quotes, jobs, discussions, resources, Business Wanted and bartering', match: under('/v1/network') },
  { key: 'crm', label: 'CRM, social leads, lead forms and automations', match: under('/v1/crm') },
  { key: 'storefront', label: 'Storefront and Business Exchange selling', match: writes('/v1/listings') },
  { key: 'event_hosting', label: 'Hosting events and sending instant invites', match: (m, p) => m === 'POST' && (p === '/v1/events' || /^\/v1\/events\/[0-9a-f-]{36}\/invites$/.test(p) || /^\/v1\/ecosystem\/events\/[0-9a-f-]{36}\/remind$/.test(p)) },
  { key: 'impact', label: 'My Numbers and the Economic Impact Engine', match: under('/v1/economic') },
  { key: 'spotlight', label: 'Spotlight media, Content Library, Scoreboard and Collaboration Rooms', match: writes('/v1/spotlight') },
  { key: 'classroom', label: 'Classroom courses and certificates', match: under('/v1/classroom') },
  { key: 'grants', label: 'Grant agent', match: under('/v1/grants') },
  { key: 'agents', label: 'AI agents', match: under('/v1/agents') },
  { key: 'introductions', label: 'Introductions and suggested matches', match: (m, p) => under('/v1/ecosystem/intros', '/v1/ecosystem/matches')(m, p) },
  { key: 'whiteboard', label: 'Whiteboard', match: under('/v1/ecosystem/whiteboards') },
  { key: 'bids', label: 'Government bids workspace', match: under('/v1/ecosystem/bids') },
  { key: 'reports', label: 'Industry reports', match: under('/v1/ecosystem/industry-report') },
  { key: 'publishing', label: 'Publishing calendar', match: under('/v1/ecosystem/publishing') },
];
export const PRODUCT_KEYS = PRODUCTS.map(p => p.key);

/** The product a request belongs to, or null when the route is not part of any membership product. */
export function productFor(method: string, url: string): Product | null {
  const path = url.split('?')[0]!.replace(/\/+$/, '');
  return PRODUCTS.find(p => p.match(method.toUpperCase(), path)) ?? null;
}
