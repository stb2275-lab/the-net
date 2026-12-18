// RR-166 (feature self-explanation audit, part F): member pages lead with what they are for and, where the audit gives them, numbered
// steps. Read as a signed-in member with a business (ADMIN_CRED). The Content Library keeps its take-down rule under More detail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminSession } from './admin-login.mjs';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const text = html => html.replace(/<!--.*?-->/gs, '').replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').replace(/ ([.,])/g, '$1');
const PAGES = [
  ['/portal/profile', 'This is what members and visitors see about your business.', ['1 Fill in your business details.', '2 Add a logo or photo.', '3 Press Preview my page to see it as visitors do.']],
  ['/portal/card', 'A card people open from your QR code.', ['1 Choose what each kind of viewer sees.', '3 When someone scans it, they get your card and can swap contacts with you.']],
  ['/portal/storefront', 'Products and services shown on your member page.', ['1 Add a product or service.', '3 Requests arrive in Inquiries and Bookings.']],
  ['/portal/feed', 'Share news, offers and wins with the whole network.', ['1 Write a post or choose a type such as Promotion or Success story.', '3 Post now or schedule it.']],
  ['/portal/networking', 'who to meet this week.', ['1 Check This week for the members suggested for you.']],
  ['/portal/introductions', 'ask for a warm introduction', ['2 Say why you want to meet.']],
  ['/portal/referrals', 'Send business to another member, and see business sent to you.', []],
  ['/portal/referrals?tab=three', 'Invite three businesses you know to join THE NET. You get credit when they are approved.', []],
  ['/portal/rooms', 'Industry rooms and project rooms', ['1 Join your industry room or start a project room.', '3 Share posts, tasks and documents inside the room.']],
  ['/portal/scoreboard', 'Businesses ranked by how many times they shared other members this month.', []],
  ['/portal/interviews', 'Nothing is published until you give consent.', ['2 The office schedules it.', '3 You approve the finished feature before it is published.']],
  ['/portal/library', 'Photos, clips and stories about your business. Approve anything the network team adds before it is used.', []],
  ['/portal/workflows', 'Set THE NET to do routine follow-up for you.', ['1 Pick a ready-made flow or start blank.', '4 Turn it on.']],
  ['/portal/agents', 'a second check reviews drafts before approval.', []],
  ['/portal/numbers', 'added up as reported.', ['2 Enter the amount and the member.', '3 It adds to your total and to the network total on the home page.']],
  ['/portal/bids', 'Private to your business. Track public contract opportunities from first look to award.', []],
  ['/portal/grants', 'Your private grant workspace.', ['1 Find a grant.', '4 Submit through the funder.']],
  ['/portal/share', 'Shares you make here count on the Share Scoreboard.', []],
];

test('member pages say what they are for and give their steps', async () => {
  const { cookie } = await adminSession();
  for (const [path, purpose, steps] of PAGES) {
    const r = await fetch(WEB + path, { headers: { cookie } });
    assert.equal(r.status, 200, path);
    const t = text(await r.text());
    assert.ok(t.includes(purpose), `${path} purpose line`);
    for (const s of steps) assert.ok(t.includes(s), `${path} step: ${s}`);
  }
  const lib = await (await fetch(WEB + '/portal/library', { headers: { cookie } })).text();
  assert.match(lib, /data-testid="library-more"[^>]*><summary>More detail<\/summary>/);
  const agents = text(await (await fetch(WEB + '/portal/agents', { headers: { cookie } })).text());
  assert.ok(!agents.includes('Supervisory Validator'));
});
