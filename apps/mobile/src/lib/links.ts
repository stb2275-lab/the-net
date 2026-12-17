// Maps website links, QR codes and thenet:// links to screens in the app. The app's screens use the same paths as
// TheNetDFW.com (/c, /m, /events, /social/p, /spotlight, /sponsors), so a link from the website opens the matching screen. Pure, so it is unit tested in Node.

const HOSTS = ['thenetdfw.com', 'www.thenetdfw.com'];

export type Target =
  | { screen: 'card'; token: string }
  | { screen: 'member'; slug: string }
  | { screen: 'event'; id: string }
  | { screen: 'post'; id: string }
  | { screen: 'spotlight' }
  | { screen: 'sponsor'; slug: string }
  | { screen: 'home' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{24}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function parseLink(raw: string, extraHosts: string[] = []): Target | null {
  let path: string;
  const s = raw.trim();
  if (s.startsWith('thenet://')) path = '/' + s.slice('thenet://'.length);
  else {
    let u: URL;
    try { u = new URL(s); } catch { return null; }
    if (!['https:', 'http:'].includes(u.protocol)) return null;
    const host = u.hostname.toLowerCase();
    const extra = extraHosts.map(h => h.toLowerCase());
    if (!HOSTS.includes(host) && !extra.includes(host)) return null;
    if (u.protocol === 'http:' && !extra.includes(host)) return null;
    path = u.pathname;
  }
  const parts = path.split(/[?#]/)[0]!.split('/').filter(Boolean).map(decodeURIComponent);
  const [a, b, c] = parts;
  if (!a) return { screen: 'home' };
  if (a === 'c' && b && TOKEN.test(b)) return { screen: 'card', token: b };
  if (a === 'm' && b && SLUG.test(b)) return { screen: 'member', slug: b };
  if (a === 'events' && b && UUID.test(b)) return { screen: 'event', id: b };
  if (a === 'social' && b === 'p' && c && UUID.test(c)) return { screen: 'post', id: c };
  if (a === 'spotlight') return { screen: 'spotlight' };
  if (a === 'sponsors' && b && SLUG.test(b)) return { screen: 'sponsor', slug: b };
  return null;
}

export function routeFor(t: Target): string {
  switch (t.screen) {
    case 'card': return `/c/${t.token}`;
    case 'member': return `/m/${t.slug}`;
    case 'event': return `/events/${t.id}`;
    case 'post': return `/social/p/${t.id}`;
    case 'spotlight': return '/spotlight';
    case 'sponsor': return `/sponsors/${t.slug}`;
    case 'home': return '/';
  }
}
