// Maps website links, QR codes and thenet:// links to screens in the app. The app's screens use the same paths as
// TheNetDFW.com (/c, /m, /events, /social/p, /spotlight, /sponsors; /portal/offers opens Member Offers), so a link from the website opens the matching screen. Pure, so it is unit tested in Node.

const HOSTS = ['thenetdfw.com', 'www.thenetdfw.com'];

export type Target =
  | { screen: 'card'; token: string }
  | { screen: 'publicForm'; token: string }
  | { screen: 'member'; slug: string; qr?: true }
  | { screen: 'event'; id: string; ref?: string }
  | { screen: 'partnerLink'; token: string }
  | { screen: 'testimonialLink'; token: string }
  | { screen: 'sharedLink'; token: string }
  | { screen: 'networking'; tab: 'overview' | 'weekly'; biz?: string }
  | { screen: 'search'; q?: string; city?: string; industry?: string }
  | { screen: 'calendar'; view: 'day' | 'week' | 'month'; date?: string; mine?: true }
  | { screen: 'post'; id: string }
  | { screen: 'spotlight' }
  | { screen: 'sponsor'; slug: string; ad?: string }
  | { screen: 'offers'; tab: 'browse' | 'passes' | 'mine'; redeem?: string }
  | { screen: 'privacy' }
  | { screen: 'inquiries'; tab?: 'pages' }
  | { screen: 'spotlightAsk'; id: string }
  | { screen: 'introductions' }
  | { screen: 'network'; tab: NetTab }
  | { screen: 'quote'; id: string }
  | { screen: 'appeal'; id: string }
  | { screen: 'conversation'; id: string }
  | { screen: 'numbers' }
  | { screen: 'crm'; tab?: 'deals' | 'reports' | 'forms' | 'social' | 'marketing' | 'appointments' | 'referral' | 'texas' | 'tickets' | 'inbox'; type?: string; conversation?: string; inboxContact?: string; when?: 'past'; month?: string; view?: 'resolved' | 'closed' | 'all'; pipelineId?: string; segment?: string; q?: string }
  | { screen: 'crmContact'; id: string }
  | { screen: 'referrals' }
  | { screen: 'classroom'; tab: 'courses' | 'teach' | 'mine' | 'levels' | 'mentors'; cat?: string }
  | { screen: 'course'; id: string }
  | { screen: 'bids'; tab: 'open' | 'closed' | 'add' | 'sources' }
  | { screen: 'myPosts'; status: 'all' | 'published' | 'draft' | 'scheduled' | 'removed' }
  | { screen: 'discussion'; id: string }
  | { screen: 'exchange'; id: string }
  | { screen: 'rooms'; invite?: string }
  | { screen: 'leadership'; thread?: string }
  | { screen: 'payments'; paid?: string }
  | { screen: 'whiteboard'; id?: string }
  | { screen: 'sponsorship'; app?: string }
  | { screen: 'interviews' }
  | { screen: 'workflows'; id?: string }
  | { screen: 'shareKit' }
  | { screen: 'brandKit' }
  | { screen: 'promotion' }
  | { screen: 'members'; tab: 'members' | 'social' | 'map' | 'chapters' }
  | { screen: 'publishing' }
  | { screen: 'scoreboard' }
  | { screen: 'publicPage'; path: '/communities' | '/government-bids' | '/grant-opportunities' | '/media' | '/contact' | '/about' | '/products' | '/academy' | '/community' | '/incubator' | '/workforce' | '/sponsors' }
  | { screen: 'incubator'; tab?: 'apply' | 'mentor' }
  | { screen: 'incubatorCert'; code: string }
  | { screen: 'shares' }
  | { screen: 'communities' }
  | { screen: 'community'; slug: string }
  | { screen: 'governance'; tab: 'board' | 'committees' | 'recognition' | 'credentials' | 'policy' | 'groupbuy' | 'ads' }
  | { screen: 'library' }
  | { screen: 'profile' }
  | { screen: 'room'; id: string }
  | { screen: 'industryReports' }
  | { screen: 'tab'; tab: 'feed' | 'discover' | 'events'; invites?: true }
  | { screen: 'launches' }
  | { screen: 'collaborations' }
  | { screen: 'onMySite' }
  | { screen: 'hosting' }
  | { screen: 'grants' }
  | { screen: 'grantProject'; id: string }
  | { screen: 'myCard' }
  | { screen: 'monthlyReport'; id: string }
  | { screen: 'listingAsk'; id: string }
  | { screen: 'signIn'; forgot?: true }
  | { screen: 'likeThis'; kind: 'post' | 'business' | 'listing' | 'spotlight' | 'event'; id: string }
  | { screen: 'resetPassword'; token: string }
  | { screen: 'verifyEmail'; token: string }
  | { screen: 'home' };

type NetTab = 'meetings' | 'quotes' | 'jobs' | 'discussions' | 'resources' | 'wanted' | 'barter';
const NET_TABS: NetTab[] = ['meetings', 'quotes', 'jobs', 'discussions', 'resources', 'wanted', 'barter'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{24}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REF = /^[A-Za-z0-9_-]{16}$/;
const EMAIL_TOKEN = /^[A-Za-z0-9_-]{20,100}$/;

export function parseLink(raw: string, extraHosts: string[] = []): Target | null {
  let path: string; let query = '';
  const s = raw.trim();
  if (s.startsWith('thenet://')) { path = '/' + s.slice('thenet://'.length); query = path.includes('?') ? path.slice(path.indexOf('?') + 1).split('#')[0]! : ''; }
  else {
    let u: URL;
    try { u = new URL(s); } catch { return null; }
    if (!['https:', 'http:'].includes(u.protocol)) return null;
    const host = u.hostname.toLowerCase();
    const extra = extraHosts.map(h => h.toLowerCase());
    if (!HOSTS.includes(host) && !extra.includes(host)) return null;
    if (u.protocol === 'http:' && !extra.includes(host)) return null;
    path = u.pathname; query = u.search.slice(1);
  }
  const parts = path.split(/[?#]/)[0]!.split('/').filter(Boolean).map(decodeURIComponent);
  const [a, b, c] = parts;
  if (!a) return { screen: 'home' };
  if (a === 'c' && b && TOKEN.test(b)) return { screen: 'card', token: b };
  // Links in the password reset and confirmation emails (/reset-password?token=, /verify-email?token=).
  if ((a === 'reset-password' || a === 'verify-email') && !b) {
    const tk = new URLSearchParams(query).get('token');
    return tk && EMAIL_TOKEN.test(tk) ? { screen: a === 'reset-password' ? 'resetPassword' : 'verifyEmail', token: tk } : null;
  }
  // A member business's public lead form (/f/<token>).
  if (a === 'f' && b && /^[A-Za-z0-9_-]{16,40}$/.test(b) && !c) return { screen: 'publicForm', token: b };
  // The member page QR code carries ?src=qr, so a question asked after a scan is marked as from the QR code (website RR-86).
  if (a === 'm' && b && SLUG.test(b)) return { screen: 'member', slug: b, ...(new URLSearchParams(query).get('src') === 'qr' ? { qr: true as const } : {}) };
  // A partner's referral link (/r/<token>) and the event page it lands on (?ref=<token>) carry the link into registration (website E-09).
  if (a === 'events' && b && UUID.test(b)) { const ref = new URLSearchParams(query).get('ref'); return ref && REF.test(ref) ? { screen: 'event', id: b, ref } : { screen: 'event', id: b }; }
  if (a === 'r' && b && REF.test(b) && !c) return { screen: 'partnerLink', token: b };
  // Website RR-204: a testimonial request link a business sent to its customer.
  if (a === 'testimonial' && b && /^[A-Za-z0-9_-]{24,64}$/.test(b) && !c) return { screen: 'testimonialLink', token: b };
  // A member's tracked Share Kit link (/s/<token>).
  if (a === 's' && b && REF.test(b) && !c) return { screen: 'sharedLink', token: b };
  // Public website pages that have a phone screen of their own: the social feed, the member directory, events,
  // the Business Exchange (the phone's Products and Services) and its Ask about this form, sign-in, and Find me someone like this.
  // THE NET Social (/social, website RR-157; older /feed links carry the same query): a post search or hashtag opens Search on posts, else the Social tab.
  if ((a === 'feed' || a === 'social') && !b) {
    const sp = new URLSearchParams(query); const tag = sp.get('tag')?.replace(/^#/, '').toLowerCase(); const q = sp.get('q')?.trim().slice(0, 120);
    if (tag && /^[\p{L}\p{N}_]{1,59}$/u.test(tag)) return { screen: 'search', q: `#${tag}` };
    return q ? { screen: 'search', q } : { screen: 'tab', tab: 'feed' };
  }
  if (a === 'events' && !b) return { screen: 'tab', tab: a };
  if (a === 'members' && !b) return { screen: 'tab', tab: 'discover' };
  // The public Search page (/search?q=&city=&industry=), website RR-147.
  if (a === 'search' && !b) {
    const sp = new URLSearchParams(query); const q = sp.get('q')?.trim().slice(0, 120); const city = sp.get('city')?.trim().slice(0, 80); const ind = sp.get('industry');
    return { screen: 'search', ...(q ? { q } : {}), ...(city ? { city } : {}), ...(ind && /^\d+$/.test(ind) ? { industry: ind } : {}) };
  }
  if (a === 'exchange' && !b) return { screen: 'publicPage', path: '/products' };
  if (a === 'exchange' && b === 'ask' && c && UUID.test(c) && !parts[3]) return { screen: 'listingAsk', id: c };
  if ((a === 'login' || a === 'forgot-password') && !b) return a === 'login' ? { screen: 'signIn' } : { screen: 'signIn', forgot: true };
  if (a === 'like-this' && !b) {
    const qs = new URLSearchParams(query); const kind = qs.get('kind'); const id = qs.get('id');
    return (kind === 'post' || kind === 'business' || kind === 'listing' || kind === 'spotlight' || kind === 'event') && id && UUID.test(id) ? { screen: 'likeThis', kind, id } : null;
  }
  if (a === 'social' && b === 'p' && c && UUID.test(c)) return { screen: 'post', id: c };
  if (a === 'spotlight' && b === 'ask' && c && UUID.test(c)) return { screen: 'spotlightAsk', id: c };
  if (a === 'spotlight') return { screen: 'spotlight' };
  if (a === 'sponsors' && b && SLUG.test(b)) {
    // Website RR-91: a sponsored placement that points to the sponsor's own page carries ?ad=<placement>.
    const ad = new URLSearchParams(query).get('ad');
    return ad && UUID.test(ad) ? { screen: 'sponsor', slug: b, ad } : { screen: 'sponsor', slug: b };
  }
  // Member Offers: notices link /portal/offers?tab=..., and a QR pass carries ?tab=mine&redeem=<code> for the offering business.
  if (a === 'portal' && b === 'offers' && !c) {
    const q = new URLSearchParams(query); const tab = q.get('tab'); const code = (q.get('redeem') ?? '').toUpperCase();
    return { screen: 'offers', tab: tab === 'passes' || tab === 'mine' ? tab : 'browse', ...(/^[A-Z2-9]{10}$/.test(code) ? { redeem: code } : {}) };
  }
  // Storefront inquiry notices, including questions from visitors, link to /portal/inquiries.
  if (a === 'portal' && b === 'inquiries' && !c) return { screen: 'inquiries', ...(new URLSearchParams(query).get('tab') === 'pages' ? { tab: 'pages' as const } : {}) };
  if (a === 'portal' && b === 'introductions' && !c) return { screen: 'introductions' };
  // Member network notices: one-to-ones (the API's /portal/one-to-ones link and /portal/network?tab=meetings), quotes and jobs.
  if (a === 'portal' && b === 'one-to-ones' && !c) return { screen: 'network', tab: 'meetings' };
  // A tab with an id opens that quote, discussion or exchange post; the saved list's tab=exchange opens Business Wanted.
  if (a === 'portal' && b === 'network' && !c) {
    const qs = new URLSearchParams(query); const tb = qs.get('tab') ?? 'meetings'; const id = qs.get('id');
    if (id && UUID.test(id)) {
      if (tb === 'quotes') return { screen: 'quote', id };
      if (tb === 'discussions') return { screen: 'discussion', id };
      if (tb === 'wanted' || tb === 'barter' || tb === 'exchange') return { screen: 'exchange', id };
    }
    if (tb === 'exchange') return { screen: 'network', tab: 'wanted' };
    if ((NET_TABS as string[]).includes(tb)) return { screen: 'network', tab: tb as NetTab };
  }
  // The API's discussion reply and exchange response notices link /portal/discussions/<id> and /portal/exchange/<id>.
  if (a === 'portal' && b === 'discussions' && c && UUID.test(c)) return { screen: 'discussion', id: c };
  if (a === 'portal' && b === 'exchange' && c && UUID.test(c)) return { screen: 'exchange', id: c };
  // Website RR-69 notice links: messages, numbers, CRM tasks, referrals and moderation appeals.
  if (a === 'portal' && b === 'messages' && !c) { const id = new URLSearchParams(query).get('id'); return id && UUID.test(id) ? { screen: 'conversation', id } : null; }
  if (a === 'portal' && b === 'numbers' && !c) return { screen: 'numbers' };
  if (a === 'portal' && b === 'crm' && !c) {
    // Website RR-71/73/74/77: a contact, the deals tab of a pipeline, a saved segment, or a search (older notices).
    const sp = new URLSearchParams(query); const tb = sp.get('tab');
    const contact = sp.get('contact'); if (contact && UUID.test(contact)) return { screen: 'crmContact', id: contact };
    if (tb === 'deals') { const pid = sp.get('pipelineId'); return pid && UUID.test(pid) ? { screen: 'crm', tab: 'deals', pipelineId: pid } : { screen: 'crm', tab: 'deals' }; }
    if (tb === 'reports') return { screen: 'crm', tab: 'reports' };
    if (tb === 'social') { const ty = sp.get('type'); return ty && /^(none|product_launch|grand_opening|business_introduction|educational_video|event_promotion|business_anniversary|community_initiative|special_offer|new_service_announcement)$/.test(ty) ? { screen: 'crm', tab: 'social', type: ty } : { screen: 'crm', tab: 'social' }; }
    if (tb === 'forms' || tb === 'marketing' || tb === 'texas') return { screen: 'crm', tab: tb };
    if (tb === 'tickets') { const v = sp.get('view'); return v === 'resolved' || v === 'closed' || v === 'all' ? { screen: 'crm', tab: 'tickets', view: v } : { screen: 'crm', tab: 'tickets' }; }
    if (tb === 'referral') { const m = sp.get('month'); return m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? { screen: 'crm', tab: 'referral', month: m } : { screen: 'crm', tab: 'referral' }; }
    // Website RR-203: the Conversation inbox, for one conversation (from Messages) or one contact (from the contact page).
    if (tb === 'inbox') { const cv = sp.get('conversation'), ic = sp.get('inboxContact'); return { screen: 'crm', tab: 'inbox', ...(cv && UUID.test(cv) ? { conversation: cv } : {}), ...(ic && UUID.test(ic) ? { inboxContact: ic } : {}) }; }
    if (tb === 'appointments') return sp.get('when') === 'past' ? { screen: 'crm', tab: 'appointments', when: 'past' } : { screen: 'crm', tab: 'appointments' };
    if (tb && tb !== 'contacts') return null;
    const seg = sp.get('segment'); if (seg && UUID.test(seg)) return { screen: 'crm', segment: seg };
    const q = sp.get('q')?.trim().slice(0, 120); if (q) return { screen: 'crm', q };
    return { screen: 'crm' };
  }
  if (a === 'portal' && b === 'referrals' && !c) return { screen: 'referrals' };
  if (a === 'portal' && b === 'appeal' && c && UUID.test(c)) return { screen: 'appeal', id: c };
  // Classroom: course published notices link ?id=<course>, mentorship requests ?tab=mentors, instructor decisions ?tab=teach (RR-179),
  // category lists ?cat=<key>. The office's Instructor applications tab stays on the website.
  if (a === 'portal' && b === 'classroom' && !c) {
    const qs = new URLSearchParams(query); const id = qs.get('id'); const tb = qs.get('tab') ?? 'courses';
    if (id) return UUID.test(id) ? { screen: 'course', id } : null;
    if (tb === 'leaders') return { screen: 'classroom', tab: 'levels' };
    const cat = qs.get('cat');
    if (tb === 'courses' && cat && /^[a-z_]{2,30}$/.test(cat)) return { screen: 'classroom', tab: 'courses', cat };
    if (tb === 'courses' || tb === 'teach' || tb === 'mine' || tb === 'levels' || tb === 'mentors') return { screen: 'classroom', tab: tb };
  }
  if (a === 'portal' && b === 'library' && !c) return { screen: 'library' };
  if (a === 'portal' && b === 'reports' && !c) return { screen: 'industryReports' };
  // Portal notice links (events, grants, card exchanges, revenue confirmations, monthly reports) open the matching phone screens.
  if (a === 'portal' && b === 'events' && !c) {
    const sp = new URLSearchParams(query); const id = sp.get('id'); const tb = sp.get('tab');
    if (id) return UUID.test(id) ? { screen: 'event', id } : null;
    if (tb === 'partner') return { screen: 'onMySite' };
    // Website RR-207: launch notices link /portal/events?tab=launches.
    if (tb === 'launches') return { screen: 'launches' };
    if (tb === 'partners' || tb === 'host' || tb === 'hosting') return { screen: 'hosting' };
    if (tb === 'invites') return { screen: 'tab', tab: 'events', invites: true };
    if (tb === 'calendar' || !tb) {
      const v = sp.get('view'); const d = sp.get('date');
      if (v === 'day' || v === 'week' || v === 'month') return { screen: 'calendar', view: v, ...(d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? { date: d } : {}), ...(sp.get('mine') === 'yes' ? { mine: true as const } : {}) };
    }
    return { screen: 'tab', tab: 'events' };
  }
  // Grant deadline notices (website RR-152) link /portal/grants?id=<project>.
  if (a === 'portal' && b === 'grants' && !c) { const id = new URLSearchParams(query).get('id'); return id ? (UUID.test(id) ? { screen: 'grantProject', id } : null) : { screen: 'grants' }; }
  // Website RR-151: the networking dashboard and the weekly plan notice (/portal/networking?tab=weekly&biz=<business>).
  if (a === 'portal' && b === 'networking' && !c) { const sp = new URLSearchParams(query); const bz = sp.get('biz'); return { screen: 'networking', tab: sp.get('tab') === 'weekly' ? 'weekly' : 'overview', ...(bz && UUID.test(bz) ? { biz: bz } : {}) }; }
  // Website RR-208: collaboration notices link /portal/connections.
  if (a === 'portal' && b === 'connections' && !c) return { screen: 'collaborations' };
  if (a === 'portal' && b === 'card' && !c) return { screen: 'myCard' };
  if (a === 'portal' && b === 'impact' && !c) return { screen: 'numbers' };
  if (a === 'portal' && b === 'monthly-reports' && !c) { const id = new URLSearchParams(query).get('id'); return id ? (UUID.test(id) ? { screen: 'monthlyReport', id } : null) : { screen: 'numbers' }; }
  if (a === 'portal' && b === 'profile' && !c) return { screen: 'profile' };
  // Governance notices open the matching tab of the phone's Governance screen.
  if (a === 'portal' && b === 'governance' && !c) {
    const tb = new URLSearchParams(query).get('tab') ?? 'board';
    return tb === 'board' || tb === 'committees' || tb === 'recognition' || tb === 'credentials' || tb === 'policy' || tb === 'groupbuy' || tb === 'ads' ? { screen: 'governance', tab: tb } : null;
  }
  // Website RR-87: Invite to collaborate links /portal/rooms?invite=<businessId>; invitation notices link /portal/rooms?tab=invites.
  // Spotlight interview notices (/portal/interviews).
  if (a === 'portal' && b === 'interviews' && !c) return { screen: 'interviews' };
  // Industry communities (/portal/communities and /portal/communities/<slug>).
  if (a === 'portal' && b === 'communities' && !c) return { screen: 'communities' };
  if (a === 'portal' && b === 'communities' && c && SLUG.test(c) && !parts[3]) {
    // Website RR-98: forum reply notices link /portal/communities/<id>?topic=<discussion>.
    const topic = new URLSearchParams(query).get('topic');
    if (topic) return UUID.test(topic) ? { screen: 'discussion', id: topic } : null;
    return { screen: 'community', slug: c };
  }
  // Share Scoreboard: the public page, and the member portal page where shares are recorded.
  if (a === 'scoreboard' && !b) return { screen: 'scoreboard' };
  // Website RR-100 public pages: industry communities, open government bids and grant opportunities.
  // The Event Gallery (/media) and the membership office form (/contact).
  if ((a === 'communities' || a === 'government-bids' || a === 'grant-opportunities' || a === 'media' || a === 'contact' || a === 'about' || a === 'products' || a === 'academy' || a === 'community' || a === 'incubator' || a === 'workforce' || a === 'sponsors') && !b) return { screen: 'publicPage', path: `/${a}` as '/communities' };
  // Website RR-188 and RR-189: the Incubator (public page, certificate check, portal page) and the Tax Credit Workforce page.
  if (a === 'incubator' && b === 'certificate' && c && /^[A-Za-z0-9]{10}$/.test(c)) return { screen: 'incubatorCert', code: c.toUpperCase() };
  if (a === 'portal' && b === 'incubator' && !c) { const tb = new URLSearchParams(query).get('tab'); return tb === 'apply' || tb === 'mentor' ? { screen: 'incubator', tab: tb } : { screen: 'incubator' }; }
  if (a === 'portal' && b === 'scoreboard' && !c) return { screen: 'shares' };
  // Members and map (/portal/members?tab=members|map|chapters) and the publishing calendar (/portal/publishing).
  if (a === 'portal' && b === 'members' && !c) {
    const tb = new URLSearchParams(query).get('tab') ?? 'members';
    return tb === 'members' || tb === 'social' || tb === 'map' || tb === 'chapters' ? { screen: 'members', tab: tb } : null;
  }
  if (a === 'portal' && b === 'publishing' && !c) return { screen: 'publishing' };
  // Share Kit (/portal/share).
  if (a === 'portal' && b === 'share' && !c) return { screen: 'shareKit' };
  // Brand Kit (/portal/brand-kit).
  if (a === 'portal' && b === 'brand-kit' && !c) return { screen: 'brandKit' };
  // Weekly Promotion (/portal/promotion).
  if (a === 'portal' && b === 'promotion' && !c) return { screen: 'promotion' };
  // CRM automations (/portal/workflows?id=<workflow>).
  if (a === 'portal' && b === 'workflows' && !c) {
    const id = new URLSearchParams(query).get('id');
    return id && UUID.test(id) ? { screen: 'workflows', id } : { screen: 'workflows' };
  }
  // Sponsorship steps (/portal/sponsors?app=<application>), also Stripe's return page after a sponsorship payment. The office view stays on the website.
  if (a === 'portal' && b === 'sponsors' && !c && new URLSearchParams(query).get('view') !== 'office') {
    const ap = new URLSearchParams(query).get('app');
    return ap && UUID.test(ap) ? { screen: 'sponsorship', app: ap } : { screen: 'sponsorship' };
  }
  // Whiteboards (/portal/whiteboard?id=<board>).
  if (a === 'portal' && b === 'whiteboard' && !c) {
    const id = new URLSearchParams(query).get('id');
    return id && UUID.test(id) ? { screen: 'whiteboard', id } : { screen: 'whiteboard' };
  }
  // Payments, and Stripe's return page after a test checkout (/portal/payments?paid=<id>).
  if (a === 'portal' && b === 'payments' && !c) {
    const pd = new URLSearchParams(query).get('paid');
    return pd && UUID.test(pd) ? { screen: 'payments', paid: pd } : { screen: 'payments' };
  }
  // Leadership mail notices (/portal/leadership?thread=<id>) open the thread in the phone's leadership portal.
  if (a === 'portal' && b === 'leadership' && !c) {
    const th = new URLSearchParams(query).get('thread');
    return th && UUID.test(th) ? { screen: 'leadership', thread: th } : { screen: 'leadership' };
  }
  if (a === 'portal' && b === 'rooms' && !c) {
    const q = new URLSearchParams(query); const id = q.get('id'); const inv = q.get('invite');
    return id && UUID.test(id) ? { screen: 'room', id } : inv && UUID.test(inv) ? { screen: 'rooms', invite: inv } : { screen: 'rooms' };
  }
  if (a === 'portal' && b === 'bids' && !c) { const tb = new URLSearchParams(query).get('tab') ?? 'open'; if (tb === 'open' || tb === 'closed' || tb === 'add' || tb === 'sources') return { screen: 'bids', tab: tb }; }
  if (a === 'portal' && b === 'feed' && c === 'manage' && !parts[3]) {
    const st = new URLSearchParams(query).get('status') ?? 'all';
    return { screen: 'myPosts', status: (['all', 'published', 'draft', 'scheduled', 'removed'] as const).find(x => x === st) ?? 'all' };
  }
  // Privacy request notices link to /portal/settings?tab=account#privacy.
  if (a === 'portal' && b === 'settings' && !c && new URLSearchParams(query).get('tab') === 'account' && /#privacy$/.test(s)) return { screen: 'privacy' };
  return null;
}

export function routeFor(t: Target): string {
  switch (t.screen) {
    case 'card': return `/c/${t.token}`;
    case 'publicForm': return `/f/${t.token}`;
    case 'member': return `/m/${t.slug}${t.qr ? '?src=qr' : ''}`;
    case 'event': return t.ref ? `/events/${t.id}?ref=${t.ref}` : `/events/${t.id}`;
    case 'partnerLink': return `/r/${t.token}`;
    case 'testimonialLink': return `/testimonial/${t.token}`;
    case 'sharedLink': return `/s/${t.token}`;
    case 'networking': return `/business/networking?tab=${t.tab}${t.biz ? `&biz=${t.biz}` : ''}`;
    case 'search': { const qs = new URLSearchParams(); if (t.q) qs.set('q', t.q); if (t.city) qs.set('city', t.city); if (t.industry) qs.set('industry', t.industry); const s = qs.toString(); return s ? `/search?${s}` : '/search'; }
    case 'calendar': return `/events?view=${t.view}${t.date ? `&date=${t.date}` : ''}${t.mine ? '&mine=yes' : ''}`;
    case 'post': return `/social/p/${t.id}`;
    case 'spotlight': return '/spotlight';
    case 'sponsor': return t.ad ? `/sponsors/${t.slug}?ad=${t.ad}` : `/sponsors/${t.slug}`;
    case 'privacy': return '/business/privacy';
    case 'inquiries': return `/business/inquiries${t.tab ? `?tab=${t.tab}` : ''}`;
    case 'spotlightAsk': return `/spotlight/ask/${t.id}`;
    case 'introductions': return '/business/introductions';
    case 'network': return `/business/network?tab=${t.tab}`;
    case 'quote': return `/business/quote/${t.id}`;
    case 'appeal': return `/business/appeal/${t.id}`;
    case 'conversation': return `/conversation/${t.id}`;
    case 'numbers': return '/business/numbers';
    case 'crm': {
      const u = new URLSearchParams();
      if (t.tab) u.set('tab', t.tab); if (t.type) u.set('type', t.type); if (t.when) u.set('when', t.when); if (t.month) u.set('month', t.month); if (t.view) u.set('view', t.view); if (t.pipelineId) u.set('pipelineId', t.pipelineId); if (t.segment) u.set('segment', t.segment); if (t.q) u.set('q', t.q); if (t.conversation) u.set('conversation', t.conversation); if (t.inboxContact) u.set('inboxContact', t.inboxContact);
      return u.size ? `/business/crm?${u}` : '/business/crm';
    }
    case 'crmContact': return `/business/contact/${t.id}`;
    case 'referrals': return '/business/referrals';
    case 'classroom': return `/business/classroom?tab=${t.tab}${t.cat ? `&cat=${t.cat}` : ''}`;
    case 'course': return `/business/course/${t.id}`;
    case 'governance': return `/business/governance?tab=${t.tab}`;
    case 'rooms': return t.invite ? `/business/rooms?invite=${t.invite}` : '/business/rooms';
    case 'interviews': return '/business/interviews';
    case 'communities': return '/business/communities';
    case 'community': return `/business/community/${t.slug}`;
    case 'scoreboard': return '/scoreboard';
    case 'publicPage': return t.path;
    case 'incubator': return t.tab ? `/business/incubator?tab=${t.tab}` : '/business/incubator';
    case 'incubatorCert': return `/incubator/certificate/${t.code}`;
    case 'shares': return '/business/shares';
    case 'shareKit': return '/business/share-kit';
    case 'brandKit': return '/business/brand-kit';
    case 'promotion': return '/business/promotion';
    case 'members': return `/business/members?tab=${t.tab}`;
    case 'publishing': return '/business/publishing';
    case 'workflows': return t.id ? `/business/workflows?id=${t.id}` : '/business/workflows';
    case 'sponsorship': return t.app ? `/business/sponsorship?app=${t.app}` : '/business/sponsorship';
    case 'whiteboard': return t.id ? `/business/whiteboard?id=${t.id}` : '/business/whiteboard';
    case 'payments': return t.paid ? `/business/payments?paid=${t.paid}` : '/business/payments';
    case 'leadership': return t.thread ? `/business/leadership?thread=${t.thread}` : '/business/leadership';
    case 'library': return '/business/library';
    case 'profile': return '/business/profile';
    case 'room': return `/business/room/${t.id}`;
    case 'bids': return `/business/bids?tab=${t.tab}`;
    case 'myPosts': return `/business/my-posts?status=${t.status}`;
    case 'discussion': return `/business/discussion/${t.id}`;
    case 'exchange': return `/business/exchange/${t.id}`;
    case 'offers': return `/business/offers?tab=${t.tab}${t.redeem ? `&redeem=${t.redeem}` : ''}`;
    case 'tab': return t.invites ? '/events?tab=invites' : `/${t.tab}`;
    case 'onMySite': return '/business/on-my-site';
    case 'launches': return '/business/launches';
    case 'collaborations': return '/business/collaborations';
    case 'hosting': return '/business/hosting';
    case 'grants': return '/business/grants';
    case 'grantProject': return `/business/grant/${t.id}`;
    case 'myCard': return '/business/card';
    case 'monthlyReport': return `/business/report/${t.id}`;
    case 'listingAsk': return `/exchange/ask/${t.id}`;
    case 'signIn': return t.forgot ? '/sign-in?mode=forgot' : '/sign-in';
    case 'likeThis': return `/like-this?kind=${t.kind}&id=${t.id}`;
    case 'industryReports': return '/business/industry-reports';
    case 'resetPassword': return `/reset-password?token=${encodeURIComponent(t.token)}`;
    case 'verifyEmail': return `/verify-email?token=${encodeURIComponent(t.token)}`;
    case 'home': return '/';
  }
}
