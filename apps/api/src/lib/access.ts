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
  { key: 'collaborations', label: 'Collaboration invitations', match: under('/v1/connections') },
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

// Click test W-01 (Steven, 19 December 2026 03:07 UTC): membership is paid, so an applicant who has not paid (or whose membership ended)
// can look but cannot save anything in the member tools. Writes under these prefixes need an active member or an office role
// (app.member_tools_ok). Applying, paying, the applicant's own business profile and page, account settings and public forms stay open.
const MEMBER_TOOL_WRITES = ['/v1/cards', '/v1/grants', '/v1/spotlight', '/v1/listings', '/v1/promotions', '/v1/sponsorship', '/v1/crm', '/v1/brand-kit',
  '/v1/cross-promotions', '/v1/ecosystem', '/v1/referrals', '/v1/messages', '/v1/network', '/v1/classroom', '/v1/social', '/v1/media', '/v1/share-kit',
  '/v1/networking', '/v1/event-partners', '/v1/offers', '/v1/revenue-reports', '/v1/agents', '/v1/economic', '/v1/campaign-rehearsals', '/v1/connections'];
// RR-223: a company that is not a member yet can apply to sponsor, sign the agreement and accept its terms; the package includes membership.
const MEMBER_TOOL_OPEN = [/^\/v1\/spotlight\/sponsors\/inquiries$/, /^\/v1\/spotlight\/sponsors\/applications$/, /^\/v1\/sponsorship\/applications\/[0-9a-f-]{36}\/sign$/,
  /^\/v1\/spotlight\/sponsors\/agreements\/[0-9a-f-]{36}\/respond$/];
export function memberToolWrite(method: string, url: string) {
  if (method.toUpperCase() === 'GET' || method.toUpperCase() === 'HEAD' || method.toUpperCase() === 'OPTIONS') return false;
  const path = url.split('?')[0]!.replace(/\/+$/, '');
  if (MEMBER_TOOL_OPEN.some(r => r.test(path))) return false;
  return MEMBER_TOOL_WRITES.some(x => path === x || path.startsWith(x + '/')) || (path === '/v1/events' || /^\/v1\/events\/[0-9a-f-]{36}\/(invites|publish)$/.test(path));
}

// Steven, 19 December 2026 (03:07 UTC): visitors who have not paid get a limited look. Verifier note on RR-187: the cap must hold in the
// API too, not only on the website. A caller without full access (signed out, or signed in without a paid membership and without an
// admin role) gets only the first few rows of the public directory, storefront and Social lists, and no further pages. A single member
// page and that member's own listings and posts stay open (Steven chose that on 19 December, 03:42 UTC).
export const VISITOR_PREVIEW = { members: 8, posts: 5, listings: 6 } as const;
export async function fullAccess(t: { query: (sql: string) => Promise<{ rows: any[] }> }): Promise<boolean> {
  return !!(await t.query('select app.member_tools_ok() as ok')).rows[0]?.ok;
}
