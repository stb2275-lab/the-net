import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requirePerm } from '../../lib/guard.js';
import { notify } from '../../lib/notify.js';
import { bad } from '../../lib/errors.js';

// RR-175 (C21-0306, Community Platform Prompt 14): ready onboarding, renewal, inactive-member and retention campaigns for the network office.
// Each campaign works out its own audience from membership records (app.member_campaign_audience), the office edits the message, and Send
// puts an in-platform notice in front of each business's owners and managers. A business gets the same campaign at most once in 30 days.
// No email or text is sent from here.
export const CAMPAIGNS = {
  onboarding: { name: 'Onboarding', who: 'Members who joined in the last 30 days.', title: 'Welcome to THE NET',
    body: 'Welcome to THE NET. Finish the Getting started steps on your Home page so members can find you and send business your way.', link: '/portal' },
  renewal: { name: 'Renewal', who: 'Members whose dues are paid through a date in the next 30 days.', title: 'Your membership renews soon',
    body: 'Your membership is paid through a date in the next 30 days. Open Settings to see the date and renew so your listing and member tools stay on.', link: '/portal/settings' },
  inactive: { name: 'Inactive members', who: 'Active members where no one at the business has signed in for 60 days.', title: 'We miss you at THE NET',
    body: 'It has been a while since anyone from your business signed in. See who to meet this week and the events coming up.', link: '/portal/networking' },
  retention: { name: 'Retention', who: 'Members whose dues are late or who are in the grace days.', title: 'Your dues need attention',
    body: 'Your membership dues are past the paid-through date. Open Settings to see your dues. Send the office a message if you need help.', link: '/portal/settings' },
} as const;
type Key = keyof typeof CAMPAIGNS;
// One Send reaches up to BATCH businesses, newest members first; the list shows the first SHOWN.
export const BATCH = 200; const SHOWN = 50;
const KEYS = Object.keys(CAMPAIGNS) as Key[];
const keyP = z.object({ key: z.enum(KEYS as [Key, ...Key[]]) });

export const memberCampaignRoutes: FastifyPluginAsyncZod = async (app) => {
  const load = async (t: any, k: Key) => {
    const c = (await t.query('select title, body, link, updated_at from member_campaigns where key = $1 and association_id = app.cur_assoc()', [k])).rows[0];
    const d = CAMPAIGNS[k];
    return { key: k, name: d.name, who: d.who, title: c?.title ?? d.title, body: c?.body ?? d.body, link: c?.link ?? d.link, edited: !!c };
  };
  app.get('/', { schema: { tags: ['admin'] } }, async (req) => app.db.tx(req.ctx(), async t => {
    await requirePerm(req, t, 'members.read');
    const out = [];
    for (const k of KEYS) {
      const aud = (await t.query('select * from app.member_campaign_audience($1)', [k])).rows;
      const last = (await t.query(`select max(sent_at) at, count(*)::int n from member_campaign_sends where key = $1 and sent_at >= now() - interval '30 days'`, [k])).rows[0];
      out.push({ ...(await load(t, k)), total: aud.length, audience: aud.slice(0, SHOWN).map(a => ({ businessId: a.business_id, name: a.name, slug: a.slug, detail: a.detail })), sentLast30Days: last.n, lastSentAt: last.at });
    }
    return { campaigns: out };
  }));
  app.put('/:key', { schema: { tags: ['admin'], params: keyP, body: z.object({ title: z.string().trim().min(3).max(120), body: z.string().trim().min(10).max(1000),
    link: z.string().trim().max(200).regex(/^\/[a-z0-9/?=&_-]*$/, 'A link inside THE NET, starting with /').optional() }) } }, async (req) => app.db.tx(req.ctx(), async t => {
    const a = req.requireUser(); await requirePerm(req, t, 'members.message');
    const k = req.params.key; const b = req.body;
    await t.query(`insert into member_campaigns(key, title, body, link, updated_by) values ($1,$2,$3,$4,$5)
      on conflict (association_id, key) do update set title = excluded.title, body = excluded.body, link = excluded.link, updated_by = excluded.updated_by, updated_at = now()`,
      [k, b.title, b.body, b.link ?? CAMPAIGNS[k].link, a.userId]);
    return { campaign: await load(t, k) };
  }));
  app.post('/:key/send', { schema: { tags: ['admin'], params: keyP, body: z.object({ confirmed: z.literal(true) }) } }, async (req) => app.db.tx(req.ctx(), async t => {
    const a = req.requireUser(); await requirePerm(req, t, 'members.message');
    const k = req.params.key; const c = await load(t, k);
    const all = (await t.query('select * from app.member_campaign_audience($1)', [k])).rows;
    const aud = all.slice(0, BATCH);
    if (!aud.length) throw bad('no_audience', 'No member business is in this campaign right now.');
    let people = 0;
    for (const m of aud) {
      const s = (await t.query(`insert into member_campaign_sends(key, business_id, sent_by) values ($1,$2,$3) returning id`, [k, m.business_id, a.userId])).rows[0];
      const users = (await t.query('select * from app.biz_leads($1) as u', [m.business_id])).rows.map(r => r.u as string);
      for (const u of users) if (await notify(t, { userId: u, event: 'membership.campaign', title: c.title, body: c.body, link: c.link, dedupeKey: `mcamp:${s.id}:${u}` })) people++;
    }
    return { sent: aud.length, people, remaining: all.length - aud.length };
  }));
};
