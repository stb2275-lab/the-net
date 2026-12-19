// Unit tests for the app's pure helpers. Node strips the TypeScript types on import.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLink, routeFor } from '../../src/lib/links.ts';
import { clipPlatform } from '../../src/lib/clips.ts';
import { money, parseDollars, tallyVisible, monthLabel, todayIso, zonedIso } from '../../src/lib/format.ts';
import { en, es } from '../../src/lib/strings.ts';
import { period, onDay, centralDay, centralMidnight, validDay, addDays } from '../../src/lib/calendar.ts';

const TOK = 'xmlgVvdcIZnBbIJrwDoKqAx8';
const ID = '2c108143-4fc3-4250-a33d-1cf526e30a9b';

test('website links and QR codes map to the matching app screen', () => {
  assert.deepEqual(parseLink(`https://thenetdfw.com/c/${TOK}`), { screen: 'card', token: TOK });
  assert.deepEqual(parseLink('https://www.thenetdfw.com/m/alpha-roofing'), { screen: 'member', slug: 'alpha-roofing' });
  assert.deepEqual(parseLink(`https://thenetdfw.com/events/${ID}?ref=abc`), { screen: 'event', id: ID });
  assert.deepEqual(parseLink(`https://thenetdfw.com/social/p/${ID}`), { screen: 'post', id: ID });
  assert.deepEqual(parseLink('https://thenetdfw.com/spotlight'), { screen: 'spotlight' });
  assert.deepEqual(parseLink('https://thenetdfw.com/sponsors/alpha-roofing'), { screen: 'sponsor', slug: 'alpha-roofing' });
  assert.equal(routeFor({ screen: 'sponsor', slug: 'alpha-roofing' }), '/sponsors/alpha-roofing');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/offers?tab=mine&redeem=abcd234567'), { screen: 'offers', tab: 'mine', redeem: 'ABCD234567' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/offers?tab=passes'), { screen: 'offers', tab: 'passes' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/offers?tab=x&redeem=bad'), { screen: 'offers', tab: 'browse' });
  assert.deepEqual(parseLink('thenet://portal/offers?tab=mine&redeem=ABCD234567'), { screen: 'offers', tab: 'mine', redeem: 'ABCD234567' });
  assert.equal(routeFor({ screen: 'offers', tab: 'mine', redeem: 'ABCD234567' }), '/business/offers?tab=mine&redeem=ABCD234567');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/rooms'), { screen: 'rooms' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/rooms?id=8f1c2d3e-1111-4222-8333-944455566677'), { screen: 'room', id: '8f1c2d3e-1111-4222-8333-944455566677' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/rooms?id=bad'), { screen: 'rooms' });
  assert.equal(routeFor({ screen: 'room', id: 'x1' }), '/business/room/x1');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/whiteboard'), { screen: 'whiteboard' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/library'), { screen: 'library' });
  assert.equal(routeFor({ screen: 'library' }), '/business/library');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/profile?lang=es'), { screen: 'profile' });
  assert.equal(routeFor({ screen: 'profile' }), '/business/profile');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/settings?tab=account#privacy'), { screen: 'privacy' });
  assert.equal(routeFor({ screen: 'privacy' }), '/business/privacy');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/inquiries'), { screen: 'inquiries' });
  assert.equal(routeFor({ screen: 'inquiries' }), '/business/inquiries');
  // Governance: every website tab opens on the phone; an unknown tab stays on the website.
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/governance?tab=board'), { screen: 'governance', tab: 'board' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/governance?tab=recognition'), { screen: 'governance', tab: 'recognition' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/governance'), { screen: 'governance', tab: 'board' });
  assert.equal(routeFor({ screen: 'governance', tab: 'committees' }), '/business/governance?tab=committees');
  // Website RR-87: Invite to collaborate and invitation notices.
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/rooms?invite=0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d'), { screen: 'rooms', invite: '0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d' });
  assert.equal(routeFor({ screen: 'rooms', invite: '0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d' }), '/business/rooms?invite=0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/rooms?tab=invites'), { screen: 'rooms' });
  // Website RR-84: the CRM reports tab.
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/crm?tab=reports'), { screen: 'crm', tab: 'reports' });
  assert.equal(routeFor({ screen: 'crm', tab: 'reports' }), '/business/crm?tab=reports');
  // Website RR-86: page question notices open the From my pages tab; the page QR code carries ?src=qr; Spotlight questions have their own page.
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/inquiries?tab=pages'), { screen: 'inquiries', tab: 'pages' });
  assert.equal(routeFor({ screen: 'inquiries', tab: 'pages' }), '/business/inquiries?tab=pages');
  assert.deepEqual(parseLink('https://thenetdfw.com/m/alpha-roofing?src=qr'), { screen: 'member', slug: 'alpha-roofing', qr: true });
  assert.equal(routeFor({ screen: 'member', slug: 'alpha-roofing', qr: true }), '/m/alpha-roofing?src=qr');
  assert.deepEqual(parseLink('https://thenetdfw.com/spotlight/ask/0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d'), { screen: 'spotlightAsk', id: '0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d' });
  assert.equal(routeFor({ screen: 'spotlightAsk', id: '0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d' }), '/spotlight/ask/0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/introductions'), { screen: 'introductions' });
  assert.equal(routeFor({ screen: 'introductions' }), '/business/introductions');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/one-to-ones'), { screen: 'network', tab: 'meetings' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/network?tab=quotes'), { screen: 'network', tab: 'quotes' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/network'), { screen: 'network', tab: 'meetings' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/network?tab=barter'), { screen: 'network', tab: 'barter' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/network?tab=exchange'), { screen: 'network', tab: 'wanted' });
  assert.equal(parseLink('https://thenetdfw.com/portal/network?tab=nothing'), null);
  const nid = '6f1c2b8e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
  assert.deepEqual(parseLink(`https://thenetdfw.com/portal/network?tab=discussions&id=${nid}`), { screen: 'discussion', id: nid });
  assert.deepEqual(parseLink(`https://thenetdfw.com/portal/network?tab=quotes&id=${nid}`), { screen: 'quote', id: nid });
  assert.deepEqual(parseLink(`https://thenetdfw.com/portal/network?tab=barter&id=${nid}`), { screen: 'exchange', id: nid });
  assert.deepEqual(parseLink(`https://thenetdfw.com/portal/discussions/${nid}`), { screen: 'discussion', id: nid });
  assert.deepEqual(parseLink(`https://thenetdfw.com/portal/exchange/${nid}`), { screen: 'exchange', id: nid });
  assert.equal(routeFor({ screen: 'discussion', id: nid }), `/business/discussion/${nid}`);
  assert.equal(routeFor({ screen: 'exchange', id: nid }), `/business/exchange/${nid}`);
  assert.equal(routeFor({ screen: 'quote', id: nid }), `/business/quote/${nid}`);
  assert.deepEqual(parseLink(`https://thenetdfw.com/portal/messages?id=${nid}`), { screen: 'conversation', id: nid });
  assert.equal(parseLink('https://thenetdfw.com/portal/messages?id=x'), null);
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/numbers'), { screen: 'numbers' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/crm'), { screen: 'crm' });
  const U = '8f1c2d3e-1111-4222-8333-944455566677';
  assert.deepEqual(parseLink(`https://thenetdfw.com/portal/crm?contact=${U}`), { screen: 'crmContact', id: U });
  assert.equal(routeFor({ screen: 'crmContact', id: U }), `/business/contact/${U}`);
  assert.deepEqual(parseLink(`https://thenetdfw.com/portal/crm?tab=deals&pipelineId=${U}`), { screen: 'crm', tab: 'deals', pipelineId: U });
  assert.equal(routeFor({ screen: 'crm', tab: 'deals', pipelineId: U }), `/business/crm?tab=deals&pipelineId=${U}`);
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/crm?tab=deals'), { screen: 'crm', tab: 'deals' });
  assert.deepEqual(parseLink(`https://thenetdfw.com/portal/crm?segment=${U}`), { screen: 'crm', segment: U });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/crm?q=ana%40example.com'), { screen: 'crm', q: 'ana@example.com' });
  assert.equal(routeFor({ screen: 'crm', q: 'ana@example.com' }), '/business/crm?q=ana%40example.com');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/crm?contact=bad'), { screen: 'crm' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/referrals'), { screen: 'referrals' });
  assert.deepEqual(parseLink(`https://thenetdfw.com/portal/appeal/${nid}`), { screen: 'appeal', id: nid });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/governance?tab=ads'), { screen: 'governance', tab: 'ads' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/governance?tab=groupbuy'), { screen: 'governance', tab: 'groupbuy' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/governance?tab=credentials'), { screen: 'governance', tab: 'credentials' });
  assert.equal(routeFor({ screen: 'governance', tab: 'policy' }), '/business/governance?tab=policy');
  assert.equal(parseLink('https://thenetdfw.com/portal/governance?tab=ledger'), null);
  // Spotlight interview notices.
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/interviews'), { screen: 'interviews' });
  assert.equal(routeFor({ screen: 'interviews' }), '/business/interviews');
  // Industry communities.
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/communities'), { screen: 'communities' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/communities/roofing-and-solar'), { screen: 'community', slug: 'roofing-and-solar' });
  assert.equal(parseLink('https://thenetdfw.com/portal/communities/Bad_Slug'), null);
  assert.equal(routeFor({ screen: 'community', slug: 'roofing-and-solar' }), '/business/community/roofing-and-solar');
  // Share Scoreboard.
  assert.deepEqual(parseLink('https://thenetdfw.com/scoreboard'), { screen: 'scoreboard' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/scoreboard'), { screen: 'shares' });
  assert.equal(routeFor({ screen: 'scoreboard' }), '/scoreboard');
  assert.equal(routeFor({ screen: 'shares' }), '/business/shares');
  // Public website pages with phone screens.
  const lid = '11111111-2222-4333-8444-555555555555';
  assert.deepEqual(parseLink('https://thenetdfw.com/feed'), { screen: 'tab', tab: 'feed' });
  // THE NET Social (website RR-157): /social and old /feed links with a search or hashtag.
  assert.deepEqual(parseLink('https://thenetdfw.com/social'), { screen: 'tab', tab: 'feed' });
  assert.deepEqual(parseLink('https://thenetdfw.com/social?tag=Dallas'), { screen: 'search', q: '#dallas' });
  assert.deepEqual(parseLink('https://thenetdfw.com/feed?tag=dallas&q=roof'), { screen: 'search', q: '#dallas' });
  assert.deepEqual(parseLink('https://thenetdfw.com/social?q=roof'), { screen: 'search', q: 'roof' });
  assert.deepEqual(parseLink('https://thenetdfw.com/social?tag=bad%20tag'), { screen: 'tab', tab: 'feed' });
  assert.equal(routeFor({ screen: 'search', q: '#dallas' }), '/search?q=%23dallas');
  assert.deepEqual(parseLink('https://thenetdfw.com/events'), { screen: 'tab', tab: 'events' });
  assert.deepEqual(parseLink('https://thenetdfw.com/members'), { screen: 'tab', tab: 'discover' });
  assert.equal(routeFor({ screen: 'tab', tab: 'discover' }), '/discover');
  assert.deepEqual(parseLink('https://thenetdfw.com/exchange'), { screen: 'publicPage', path: '/products' });
  assert.deepEqual(parseLink(`https://thenetdfw.com/exchange/ask/${lid}`), { screen: 'listingAsk', id: lid });
  assert.equal(parseLink('https://thenetdfw.com/exchange/ask/not-an-id'), null);
  assert.equal(routeFor({ screen: 'listingAsk', id: lid }), `/exchange/ask/${lid}`);
  assert.deepEqual(parseLink('https://thenetdfw.com/login'), { screen: 'signIn' });
  assert.deepEqual(parseLink('https://thenetdfw.com/forgot-password'), { screen: 'signIn', forgot: true });
  assert.equal(routeFor({ screen: 'signIn', forgot: true }), '/sign-in?mode=forgot');
  assert.deepEqual(parseLink(`https://thenetdfw.com/like-this?kind=listing&id=${lid}`), { screen: 'likeThis', kind: 'listing', id: lid });
  assert.equal(parseLink(`https://thenetdfw.com/like-this?kind=other&id=${lid}`), null);
  assert.equal(routeFor({ screen: 'likeThis', kind: 'listing', id: lid }), `/like-this?kind=listing&id=${lid}`);
  // Industry reports.
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/reports'), { screen: 'industryReports' });
  assert.equal(routeFor({ screen: 'industryReports' }), '/business/industry-reports');
  // Portal notice links for events, grants, card exchanges, revenue confirmations and monthly reports.
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/events?tab=partner'), { screen: 'onMySite' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/events?tab=launches'), { screen: 'launches' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/connections'), { screen: 'collaborations' });
  assert.equal(routeFor({ screen: 'launches' }), '/business/launches');
  assert.equal(routeFor({ screen: 'collaborations' }), '/business/collaborations');
  assert.equal(routeFor({ screen: 'onMySite' }), '/business/on-my-site');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/events?tab=partners'), { screen: 'hosting' });
  assert.equal(routeFor({ screen: 'hosting' }), '/business/hosting');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/events?tab=invites'), { screen: 'tab', tab: 'events', invites: true });
  assert.equal(routeFor({ screen: 'tab', tab: 'events', invites: true }), '/events?tab=invites');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/events'), { screen: 'tab', tab: 'events' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/events?id=11111111-2222-4333-8444-555555555555'), { screen: 'event', id: '11111111-2222-4333-8444-555555555555' });
  assert.equal(parseLink('https://thenetdfw.com/portal/events?id=bad'), null);
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/grants'), { screen: 'grants' });
  assert.equal(routeFor({ screen: 'grants' }), '/business/grants');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/grants?id=11111111-2222-4333-8444-555555555555'), { screen: 'grantProject', id: '11111111-2222-4333-8444-555555555555' });
  assert.equal(routeFor({ screen: 'grantProject', id: '11111111-2222-4333-8444-555555555555' }), '/business/grant/11111111-2222-4333-8444-555555555555');
  assert.equal(parseLink('https://thenetdfw.com/portal/grants?id=bad'), null);
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/card#exchanges'), { screen: 'myCard' });
  assert.equal(routeFor({ screen: 'myCard' }), '/business/card');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/impact?tab=confirm'), { screen: 'numbers' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/monthly-reports?id=11111111-2222-4333-8444-555555555555'), { screen: 'monthlyReport', id: '11111111-2222-4333-8444-555555555555' });
  assert.equal(routeFor({ screen: 'monthlyReport', id: '11111111-2222-4333-8444-555555555555' }), '/business/report/11111111-2222-4333-8444-555555555555');
  assert.deepEqual(parseLink('https://thenetdfw.com/r/AbCdEfGhIjKlMnOp'), { screen: 'partnerLink', token: 'AbCdEfGhIjKlMnOp' });
  assert.equal(routeFor({ screen: 'partnerLink', token: 'AbCdEfGhIjKlMnOp' }), '/r/AbCdEfGhIjKlMnOp');
  // Website RR-204: a testimonial request link.
  assert.deepEqual(parseLink('https://thenetdfw.com/testimonial/AbCdEfGhIjKlMnOpQrStUvWx12'), { screen: 'testimonialLink', token: 'AbCdEfGhIjKlMnOpQrStUvWx12' });
  assert.equal(routeFor({ screen: 'testimonialLink', token: 'AbCdEfGhIjKlMnOpQrStUvWx12' }), '/testimonial/AbCdEfGhIjKlMnOpQrStUvWx12');
  assert.equal(parseLink('https://thenetdfw.com/testimonial/short'), null);
  assert.equal(parseLink('https://thenetdfw.com/r/short'), null);
  assert.deepEqual(parseLink('https://thenetdfw.com/search?q=%23roofing&city=Dallas&industry=12'), { screen: 'search', q: '#roofing', city: 'Dallas', industry: '12' });
  assert.equal(routeFor({ screen: 'search', q: '#roofing', city: 'Dallas', industry: '12' }), '/search?q=%23roofing&city=Dallas&industry=12');
  assert.deepEqual(parseLink('https://thenetdfw.com/search'), { screen: 'search' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/networking?tab=weekly&biz=11111111-2222-4333-8444-555555555555'), { screen: 'networking', tab: 'weekly', biz: '11111111-2222-4333-8444-555555555555' });
  assert.equal(routeFor({ screen: 'networking', tab: 'weekly', biz: '11111111-2222-4333-8444-555555555555' }), '/business/networking?tab=weekly&biz=11111111-2222-4333-8444-555555555555');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/networking'), { screen: 'networking', tab: 'overview' });
  assert.equal(routeFor({ screen: 'search' }), '/search');
  assert.deepEqual(parseLink('https://thenetdfw.com/s/AbCdEfGhIjKlMnOp'), { screen: 'sharedLink', token: 'AbCdEfGhIjKlMnOp' });
  assert.equal(routeFor({ screen: 'sharedLink', token: 'AbCdEfGhIjKlMnOp' }), '/s/AbCdEfGhIjKlMnOp');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/events?tab=calendar&view=month&date=2027-01-05&mine=yes'), { screen: 'calendar', view: 'month', date: '2027-01-05', mine: true });
  assert.equal(routeFor({ screen: 'calendar', view: 'month', date: '2027-01-05', mine: true }), '/events?view=month&date=2027-01-05&mine=yes');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/events?tab=calendar&view=week'), { screen: 'calendar', view: 'week' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/events?tab=calendar'), { screen: 'tab', tab: 'events' });
  assert.deepEqual(parseLink('https://thenetdfw.com/events/11111111-2222-4333-8444-555555555555?ref=AbCdEfGhIjKlMnOp'), { screen: 'event', id: '11111111-2222-4333-8444-555555555555', ref: 'AbCdEfGhIjKlMnOp' });
  assert.equal(routeFor({ screen: 'event', id: '11111111-2222-4333-8444-555555555555', ref: 'AbCdEfGhIjKlMnOp' }), '/events/11111111-2222-4333-8444-555555555555?ref=AbCdEfGhIjKlMnOp');
  assert.deepEqual(parseLink('https://thenetdfw.com/events/11111111-2222-4333-8444-555555555555?ref=bad'), { screen: 'event', id: '11111111-2222-4333-8444-555555555555' });
  // Password reset and email confirmation links.
  const etk = 'Abc_def-0123456789xyzABCDEFGHIJKLMNOPQRSTU';
  assert.deepEqual(parseLink(`https://thenetdfw.com/reset-password?token=${etk}`), { screen: 'resetPassword', token: etk });
  assert.deepEqual(parseLink(`https://thenetdfw.com/verify-email?token=${etk}`), { screen: 'verifyEmail', token: etk });
  assert.equal(parseLink('https://thenetdfw.com/reset-password?token=short'), null);
  assert.equal(parseLink('https://thenetdfw.com/verify-email'), null);
  assert.equal(routeFor({ screen: 'resetPassword', token: etk }), `/reset-password?token=${etk}`);
  assert.equal(routeFor({ screen: 'verifyEmail', token: etk }), `/verify-email?token=${etk}`);
  // Share Kit.
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/share'), { screen: 'shareKit' });
  assert.equal(routeFor({ screen: 'shareKit' }), '/business/share-kit');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/brand-kit'), { screen: 'brandKit' });
  assert.equal(routeFor({ screen: 'brandKit' }), '/business/brand-kit');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/promotion'), { screen: 'promotion' });
  assert.equal(routeFor({ screen: 'promotion' }), '/business/promotion');
  // Members and map, chapters, publishing calendar.
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/members'), { screen: 'members', tab: 'members' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/members?tab=chapters'), { screen: 'members', tab: 'chapters' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/members?tab=social'), { screen: 'members', tab: 'social' });
  assert.equal(parseLink('https://thenetdfw.com/portal/members?tab=other'), null);
  assert.equal(routeFor({ screen: 'members', tab: 'map' }), '/business/members?tab=map');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/publishing'), { screen: 'publishing' });
  // Community forum reply notices open the topic.
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/communities/0b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f?topic=1b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f'), { screen: 'discussion', id: '1b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f' });
  assert.equal(parseLink('https://thenetdfw.com/portal/communities/roofing?topic=nope'), null);
  // Sponsored placement links name the placement.
  assert.deepEqual(parseLink('https://thenetdfw.com/sponsors/alpha-roofing?ad=0b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f'), { screen: 'sponsor', slug: 'alpha-roofing', ad: '0b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f' });
  assert.deepEqual(parseLink('https://thenetdfw.com/f/Ab3_dEf-GhIjKlMnOpQr'), { screen: 'publicForm', token: 'Ab3_dEf-GhIjKlMnOpQr' });
  assert.equal(parseLink('https://thenetdfw.com/f/short'), null);
  assert.equal(routeFor({ screen: 'publicForm', token: 'Ab3_dEf-GhIjKlMnOpQr' }), '/f/Ab3_dEf-GhIjKlMnOpQr');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/crm?tab=forms'), { screen: 'crm', tab: 'forms' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/crm?tab=marketing'), { screen: 'crm', tab: 'marketing' });
  assert.equal(routeFor({ screen: 'crm', tab: 'social' }), '/business/crm?tab=social');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/crm?tab=social&type=grand_opening'), { screen: 'crm', tab: 'social', type: 'grand_opening' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/crm?tab=social&type=bogus'), { screen: 'crm', tab: 'social' });
  assert.equal(routeFor({ screen: 'crm', tab: 'social', type: 'none' }), '/business/crm?tab=social&type=none');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/crm?tab=appointments&when=past'), { screen: 'crm', tab: 'appointments', when: 'past' });
  assert.equal(routeFor({ screen: 'crm', tab: 'appointments' }), '/business/crm?tab=appointments');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/crm?tab=referral&month=2026-11'), { screen: 'crm', tab: 'referral', month: '2026-11' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/crm?tab=referral&month=2026-13'), { screen: 'crm', tab: 'referral' });
  assert.equal(routeFor({ screen: 'crm', tab: 'referral', month: '2026-11' }), '/business/crm?tab=referral&month=2026-11');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/crm?tab=texas'), { screen: 'crm', tab: 'texas' });
  assert.equal(routeFor({ screen: 'crm', tab: 'texas' }), '/business/crm?tab=texas');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/crm?tab=tickets&view=closed'), { screen: 'crm', tab: 'tickets', view: 'closed' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/crm?tab=tickets&view=x'), { screen: 'crm', tab: 'tickets' });
  // Website RR-203: the Conversation inbox for one conversation or one contact.
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/crm?tab=inbox&conversation=11111111-1111-4111-8111-111111111111'), { screen: 'crm', tab: 'inbox', conversation: '11111111-1111-4111-8111-111111111111' });
  assert.equal(routeFor({ screen: 'crm', tab: 'inbox', inboxContact: '11111111-1111-4111-8111-111111111111' }), '/business/crm?tab=inbox&inboxContact=11111111-1111-4111-8111-111111111111');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/crm?tab=inbox&conversation=nope'), { screen: 'crm', tab: 'inbox' });
  assert.equal(routeFor({ screen: 'crm', tab: 'tickets', view: 'all' }), '/business/crm?tab=tickets&view=all');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/sponsors?app=0b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f'), { screen: 'sponsorship', app: '0b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/sponsors'), { screen: 'sponsorship' });
  assert.notDeepEqual(parseLink('https://thenetdfw.com/portal/sponsors?view=office'), { screen: 'sponsorship' });
  assert.equal(routeFor({ screen: 'sponsorship', app: '0b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f' }), '/business/sponsorship?app=0b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f');
  assert.deepEqual(parseLink('https://thenetdfw.com/sponsors/alpha-roofing?ad=x'), { screen: 'sponsor', slug: 'alpha-roofing' });
  assert.equal(routeFor({ screen: 'sponsor', slug: 'alpha-roofing', ad: '0b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f' }), '/sponsors/alpha-roofing?ad=0b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f');
  // Public communities, government bids and grant opportunities.
  for (const x of ['/communities', '/government-bids', '/grant-opportunities', '/media', '/contact', '/about', '/products', '/academy', '/community', '/incubator', '/workforce', '/sponsors']) {
    assert.deepEqual(parseLink(`https://thenetdfw.com${x}`), { screen: 'publicPage', path: x });
    assert.equal(routeFor({ screen: 'publicPage', path: x }), x);
  }
  // Website RR-188: incubator notices link /portal/incubator and the graduation notice links the certificate check.
  assert.equal(routeFor(parseLink('https://thenetdfw.com/portal/incubator')), '/business/incubator');
  assert.equal(routeFor(parseLink('https://thenetdfw.com/portal/incubator?tab=mentor')), '/business/incubator?tab=mentor');
  assert.equal(routeFor(parseLink('https://thenetdfw.com/incubator/certificate/abcdefgh23')), '/incubator/certificate/ABCDEFGH23');
  assert.equal(parseLink('https://thenetdfw.com/incubator/certificate/short'), null);
  // Event Gallery platforms, the same names as the website.
  assert.equal(clipPlatform('https://youtu.be/dQw4w9WgXcQ'), 'YouTube');
  assert.equal(clipPlatform('https://www.tiktok.com/@a/video/123'), 'TikTok');
  assert.equal(clipPlatform('https://m.facebook.com/watch?v=1'), 'Facebook');
  assert.equal(clipPlatform('https://twitter.com/a/status/1'), 'X');
  assert.equal(clipPlatform('http://youtu.be/dQw4w9WgXcQ'), null);
  assert.equal(clipPlatform('https://example.com/v'), null);
  assert.equal(routeFor({ screen: 'publishing' }), '/business/publishing');
  // CRM automations.
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/workflows'), { screen: 'workflows' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/workflows?id=0b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f'), { screen: 'workflows', id: '0b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f' });
  assert.equal(routeFor({ screen: 'workflows', id: '0b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f' }), '/business/workflows?id=0b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f');
  // Whiteboards.
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/whiteboard?id=0b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f'), { screen: 'whiteboard', id: '0b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f' });
  assert.equal(routeFor({ screen: 'whiteboard' }), '/business/whiteboard');
  // Payments and the Stripe return page.
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/payments?paid=0b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f'), { screen: 'payments', paid: '0b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/payments'), { screen: 'payments' });
  assert.equal(routeFor({ screen: 'payments' }), '/business/payments');
  // Leadership mail notices open the thread on the phone.
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/leadership?thread=0b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f'), { screen: 'leadership', thread: '0b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/leadership'), { screen: 'leadership' });
  assert.equal(routeFor({ screen: 'leadership', thread: '0b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f' }), '/business/leadership?thread=0b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f');
  assert.equal(routeFor({ screen: 'appeal', id: nid }), `/business/appeal/${nid}`);
  assert.equal(routeFor({ screen: 'conversation', id: nid }), `/conversation/${nid}`);
  assert.equal(routeFor({ screen: 'numbers' }), '/business/numbers');
  assert.equal(routeFor({ screen: 'crm' }), '/business/crm');
  assert.equal(routeFor({ screen: 'referrals' }), '/business/referrals');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/classroom'), { screen: 'classroom', tab: 'courses' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/classroom?tab=mentors'), { screen: 'classroom', tab: 'mentors' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/classroom?tab=leaders'), { screen: 'classroom', tab: 'levels' });
  assert.deepEqual(parseLink(`https://thenetdfw.com/portal/classroom?id=${nid}`), { screen: 'course', id: nid });
  assert.equal(parseLink('https://thenetdfw.com/portal/classroom?id=nope'), null);
  assert.equal(routeFor({ screen: 'classroom', tab: 'mentors' }), '/business/classroom?tab=mentors');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/classroom?tab=teach'), { screen: 'classroom', tab: 'teach' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/classroom?cat=personal_credit'), { screen: 'classroom', tab: 'courses', cat: 'personal_credit' });
  assert.equal(routeFor({ screen: 'classroom', tab: 'courses', cat: 'wellbeing' }), '/business/classroom?tab=courses&cat=wellbeing');
  assert.equal(routeFor({ screen: 'course', id: nid }), `/business/course/${nid}`);
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/bids'), { screen: 'bids', tab: 'open' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/bids?tab=sources'), { screen: 'bids', tab: 'sources' });
  assert.equal(routeFor({ screen: 'bids', tab: 'add' }), '/business/bids?tab=add');
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/feed/manage?status=removed'), { screen: 'myPosts', status: 'removed' });
  assert.deepEqual(parseLink('https://thenetdfw.com/portal/feed/manage'), { screen: 'myPosts', status: 'all' });
  assert.equal(routeFor({ screen: 'myPosts', status: 'draft' }), '/business/my-posts?status=draft');
  assert.equal(routeFor({ screen: 'network', tab: 'jobs' }), '/business/network?tab=jobs');
  assert.equal(parseLink('https://thenetdfw.com/portal/settings?tab=account'), null);
  assert.deepEqual(parseLink(`thenet://c/${TOK}`), { screen: 'card', token: TOK });
  assert.equal(routeFor({ screen: 'card', token: TOK }), `/c/${TOK}`);
  assert.equal(routeFor({ screen: 'member', slug: 'alpha-roofing' }), '/m/alpha-roofing');
});

test('other sites, plain http and malformed codes are refused', () => {
  assert.equal(parseLink(`https://example.com/c/${TOK}`), null);
  assert.equal(parseLink(`https://thenetdfw.com.evil.com/c/${TOK}`), null);
  assert.equal(parseLink(`http://thenetdfw.com/c/${TOK}`), null);
  assert.equal(parseLink('https://thenetdfw.com/c/short'), null);
  assert.equal(parseLink('https://thenetdfw.com/events/not-a-uuid'), null);
  assert.equal(parseLink('javascript:alert(1)'), null);
  assert.equal(parseLink('not a link'), null);
  assert.deepEqual(parseLink('http://localhost:3000/m/alpha', ['localhost']), { screen: 'member', slug: 'alpha' });
});

test('dollar amounts typed by members become whole cents', () => {
  assert.equal(parseDollars('2,500'), 250000);
  assert.equal(parseDollars('$300.5'), 30050);
  assert.equal(parseDollars('0'), null);
  assert.equal(parseDollars('-5'), null);
  assert.equal(parseDollars('12.345'), null);
  assert.equal(parseDollars('abc'), null);
  assert.equal(money(175000), '$1,750');
  assert.equal(money(30050), '$300.50');
});

test('the home tally shows only from three reporting businesses, the website rule', () => {
  assert.equal(tallyVisible({ amountCents: 1000, reports: 2, businesses: 2, shownFrom: 3 }), false);
  assert.equal(tallyVisible({ amountCents: 1000, reports: 3, businesses: 3, shownFrom: 3 }), true);
  assert.equal(tallyVisible({ amountCents: null, reports: 0, businesses: 0, shownFrom: 3 }), false);
  assert.equal(tallyVisible(null), false);
});

test('dates', () => {
  assert.equal(monthLabel('2026-12-01T00:00:00.000Z'), 'December 2026');
  assert.match(monthLabel('2026-12-01', 'es'), /diciembre/i);
  assert.equal(todayIso(new Date('2026-12-17T05:00:00Z')), '2026-12-16');
});

test('English and Spanish carry the same words, none empty, and THE NET is never called a club', () => {
  assert.deepEqual(Object.keys(es).sort(), Object.keys(en).sort());
  for (const [k, v] of [...Object.entries(en), ...Object.entries(es)]) {
    assert.ok(String(v).trim(), `empty string ${k}`);
    assert.doesNotMatch(String(v), /\bclub\b/i, k);
  }
  const same = Object.keys(en).filter(k => en[k] === es[k] && !['appName', 'tabSocial', 'english', 'spanish', 'kindVideo', 'rcVideo', 'feedLocal', 'crm', 'rfLocal', 'gvNo', 'gvChoice_no', 'gvFinal', 'ldCc', 'wbColor', 'wbLane_ideas', 'leadSrc_spotlight', 'leadSrc_bring_three', 'tkP_normal', 'srvOpt_No'].includes(k));
  assert.deepEqual(same, [], 'every visible phrase is translated');
});

test('offset paging asks for one extra row and stops when there are no more', async () => {
  const { offsetPage } = await import('../../src/lib/usePaged.ts');
  const all = Array.from({ length: 53 }, (_, i) => i);
  const get = async (limit, offset) => all.slice(offset, offset + limit);
  const p1 = await offsetPage(get, null, 25);
  assert.deepEqual([p1.rows.length, p1.rows[0], p1.next], [25, 0, 25]);
  const p2 = await offsetPage(get, p1.next, 25);
  assert.deepEqual([p2.rows.length, p2.rows[0], p2.next], [25, 25, 50]);
  const p3 = await offsetPage(get, p2.next, 25);
  assert.deepEqual([p3.rows.length, p3.rows.at(-1), p3.next], [3, 52, null]);
  const exact = await offsetPage(async (l, o) => all.slice(0, 50).slice(o, o + l), 25, 25);
  assert.equal(exact.next, null);
});

test('host event times typed in Central time keep the right offset across daylight saving', () => {
  assert.equal(zonedIso('2027-01-14', '18:30'), '2027-01-14T18:30:00-06:00');
  assert.equal(zonedIso('2027-07-04', '9:05'), '2027-07-04T09:05:00-05:00');
  assert.equal(new Date(zonedIso('2027-07-04', '09:05')).toISOString(), '2027-07-04T14:05:00.000Z');
  assert.equal(zonedIso('2027-02-30', '10:00'), null);
  assert.equal(zonedIso('2027-01-14', '25:00'), null);
  assert.equal(zonedIso('Jan 14', '10:00'), null);
});

test('event calendar periods are Central days, the same as the website calendar', () => {
  assert.equal(centralMidnight('2026-12-18'), '2026-12-18T06:00:00.000Z');
  assert.equal(centralMidnight('2026-07-04'), '2026-07-04T05:00:00.000Z');
  assert.equal(centralDay('2026-12-18T05:59:00Z'), '2026-12-17');
  assert.equal(centralDay('2026-12-18T06:00:00Z'), '2026-12-18');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.ok(validDay('2026-02-28')); assert.ok(!validDay('2026-2-28')); assert.ok(!validDay(undefined));
  assert.deepEqual(period('day', '2026-12-18'), { start: '2026-12-18', end: '2026-12-19', prev: '2026-12-17', from: '2026-12-18T06:00:00.000Z', to: '2026-12-19T05:59:59.999Z', days: 1 });
  // 18 December 2026 is a Friday; the week runs Sunday to Saturday.
  const w = period('week', '2026-12-18');
  assert.deepEqual([w.start, w.end, w.prev, w.days], ['2026-12-13', '2026-12-20', '2026-12-06', 7]);
  const m = period('month', '2026-03-18');
  assert.deepEqual([m.start, m.end, m.prev, m.days, m.from, m.to], ['2026-03-01', '2026-04-01', '2026-02-01', 31, '2026-03-01T06:00:00.000Z', '2026-04-01T04:59:59.999Z']);
  const ev = [{ startsAt: '2026-12-18T23:00:00Z', endsAt: '2026-12-19T07:00:00Z' }, { startsAt: '2026-12-19T15:00:00Z', endsAt: '2026-12-19T17:00:00Z' }];
  assert.equal(onDay(ev, '2026-12-18').length, 1);
  assert.equal(onDay(ev, '2026-12-19').length, 2);
  assert.equal(onDay(ev, '2026-12-20').length, 0);
});

test('social handles: tag line and links match the website rules (RR-M108)', async () => {
  const { tagList, handleUrl, withTags } = await import('../../src/lib/handles.ts');
  const h = { instagram: 'shop', facebook: 'shop.dfw', linkedin: 'company/shop-dfw', tiktok: null };
  assert.deepEqual(tagList(h).map(x => `${x.label} ${x.tag}`), ['Instagram @shop', 'Facebook @shop.dfw', 'LinkedIn shop-dfw']);
  assert.equal(handleUrl('linkedin', 'shop-dfw'), 'https://www.linkedin.com/company/shop-dfw');
  assert.equal(handleUrl('linkedin', 'in/pat'), 'https://www.linkedin.com/in/pat');
  assert.equal(handleUrl('tiktok', 'shop'), 'https://www.tiktok.com/@shop');
  assert.equal(withTags('Hi', h), 'Hi\n\nInstagram @shop · Facebook @shop.dfw · LinkedIn shop-dfw');
  assert.equal(withTags('Hi', {}), 'Hi');
  for (const k of ['socHandlesTitle', 'socHandlesNote', 'socHandle', 'socHandlesSave', 'socTagUs', 'socTag', 'socTagNote']) assert.ok(en[k] && es[k], k);
});
