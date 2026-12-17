import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { bad, notFound, forbidden } from '../../lib/errors.js';
import { requireActiveMember, requireBizRole } from '../../lib/guard.js';
import { notify } from '../../lib/notify.js';
import { award } from './classroom.js';
import { conflict } from '../../lib/errors.js';
import type { Tx } from '../../db.js';

// R-06 Bring Three follow-ups. Internal CRM tasks for the sponsor, never messages to the invitee. Each task has a unique key, so a restart
// cannot create the same reminder twice. Follow-ups run only while the invitation is out and nothing has stopped it.
const B3_LIVE = `i.status in ('invited','delivered','interested') and i.sent_at is not null and i.replied_at is null and i.opted_out_at is null and i.paused_at is null
  and (i.token_expires_at is null or i.token_expires_at > now())`;
export async function cancelB3Followups(t: Tx, inviteId: string) {
  await t.query(`update crm_tasks set status = 'canceled', completed_at = now() where status = 'open' and dedupe_key in ($1, $2)`, [`b3:${inviteId}:first`, `b3:${inviteId}:final`]);
}
export async function bringThreeFollowups(t: Tx) {
  // Stop: cancel open follow-ups for invitations that replied, opted out, declined, expired, enrolled or were paused since the last run.
  await t.query(`update crm_tasks k set status = 'canceled', completed_at = now() from bring_three_invites i
    where k.status = 'open' and k.dedupe_key in ('b3:' || i.id || ':first', 'b3:' || i.id || ':final') and not (${B3_LIVE})`);
  let made = 0;
  for (const [step, col, title] of [['first', 'first_days', 'Follow up on your Bring Three invitation to'], ['final', 'final_days', 'Final follow-up on your Bring Three invitation to']] as const) {
    const r = await t.query(`insert into crm_tasks(business_id, contact_id, title, due_at, assigned_to, origin, dedupe_key, created_by)
      select i.sponsor_business_id, i.crm_contact_id, '${title} ' || i.business_name, now(), i.sponsor_user_id, 'bring_three', 'b3:' || i.id || ':${step}', i.sponsor_user_id
      from bring_three_invites i left join bring_three_settings s on s.business_id = i.sponsor_business_id
      where ${B3_LIVE} and i.sent_at + make_interval(days => coalesce(s.${col}, ${step === 'first' ? 3 : 7})) <= now()
      on conflict (dedupe_key) do nothing`);
    made += r.rowCount ?? 0;
  }
  return made;
}

const uuid = z.string().uuid();
const SOURCES = ['direct', 'directory', 'request', 'event', 'matchmaker', 'social', 'spotlight', 'storefront', 'qr', 'email_campaign', 'introduction', 'bid', 'grant', 'website', 'sponsor'] as const;
// Forward order of a referral. Declined, lost and withdrawn close it from any open stage.
export const STAGES = ['submitted', 'accepted', 'contact_established', 'opportunity_qualified', 'meeting_scheduled', 'proposal_submitted', 'contract_executed', 'payment_received', 'completed'] as const;
const CLOSED = ['completed', 'declined', 'lost', 'withdrawn'];

export const referralRoutes: FastifyPluginAsyncZod = async (app) => {
  const view = (r: any, party: 'referrer' | 'receiver') => {
    // The prospect's contact details reach the receiver only after acceptance and only when the referrer recorded permission to share them.
    const reveal = party === 'referrer' || (r.prospect_permission && r.stage !== 'submitted' && !['declined', 'withdrawn'].includes(r.stage));
    let contact: string | null = null;
    if (reveal && r.prospect_contact_enc) { try { contact = app.crypto.decrypt(r.prospect_contact_enc, 'ref:' + r.id); } catch { contact = null; } }
    return { id: r.id, number: r.referral_no, party, stage: r.stage, stageChangedAt: r.stage_changed_at, createdAt: r.created_at,
      from: { businessId: r.referring_business_id, name: r.from_name, slug: r.from_slug }, to: { businessId: r.receiving_business_id, name: r.to_name, slug: r.to_slug },
      prospectLabel: r.prospect_label, prospectContact: contact, prospectPermission: r.prospect_permission, summary: r.summary, source: r.source,
      requestedService: r.requested_service, estimatedValueCents: r.estimated_value_cents == null ? null : Number(r.estimated_value_cents), currency: r.currency,
      followUpDate: r.follow_up_date, declineReason: r.decline_reason, confidential: r.confidential };
  };
  const SEL = `select r.*, fb.display_name as from_name, fb.slug as from_slug, tb.display_name as to_name, tb.slug as to_slug
    from referrals r join businesses fb on fb.id = r.referring_business_id join businesses tb on tb.id = r.receiving_business_id`;

  app.post('/', { config: { rateLimit: { max: 30, timeWindow: '1 hour' } }, schema: { tags: ['referrals'], body: z.object({
    fromBusinessId: uuid, toBusinessId: uuid, prospectLabel: z.string().trim().min(1).max(160), prospectContact: z.string().trim().max(500).optional(),
    prospectPermission: z.boolean().default(false), permissionNote: z.string().max(300).optional(), summary: z.string().trim().min(5).max(2000),
    source: z.enum(SOURCES).default('direct'), requestedService: z.string().max(300).optional(), estimatedValueCents: z.number().int().min(0).optional(),
    followUpDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), confidential: z.boolean().default(false) }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (b.fromBusinessId === b.toBusinessId) throw bad('same_business', 'Choose another member business.');
    if (b.prospectContact && !b.prospectPermission) throw bad('permission_required', 'Confirm the prospect agreed to have their contact details shared, or leave the details out.');
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      await requireBizRole(t, b.fromBusinessId, ['owner', 'manager', 'sales_rep', 'assistant']);
      const to = (await t.query(`select id, display_name from businesses where id = $1 and app.biz_listed(id)`, [b.toBusinessId])).rows[0];
      if (!to) throw notFound('member business');
      const key = createHash('sha256').update([b.fromBusinessId, b.toBusinessId, b.prospectLabel.toLowerCase(), new Date().toISOString().slice(0, 10)].join('|')).digest('hex');
      if ((await t.query('select 1 from referrals where dedupe_key = $1', [key])).rowCount) throw bad('duplicate_referral', 'This referral was already sent today.');
      const r = (await t.query(`insert into referrals(referring_business_id, referring_user_id, receiving_business_id, prospect_label, prospect_permission, prospect_permission_note,
        summary, source, requested_service, estimated_value_cents, follow_up_date, confidential, dedupe_key) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id, referral_no`,
        [b.fromBusinessId, a.userId, b.toBusinessId, b.prospectLabel, b.prospectPermission, b.permissionNote ?? null, b.summary, b.source, b.requestedService ?? null,
          b.estimatedValueCents ?? null, b.followUpDate ?? null, b.confidential, key])).rows[0];
      if (b.prospectContact) await t.query('update referrals set prospect_contact_enc = $2 where id = $1', [r.id, app.crypto.encrypt(b.prospectContact, 'ref:' + r.id)]);
      await t.query(`insert into referral_events(referral_id, actor_user_id, to_stage) values ($1,$2,'submitted')`, [r.id, a.userId]);
      const leads = (await t.query('select * from app.biz_leads($1) as u', [b.toBusinessId])).rows;
      for (const l of leads) await notify(t, { userId: l.u, event: 'referral.received', title: 'New referral', body: `${b.prospectLabel}: ${b.summary.slice(0, 120)}`, link: `/portal/referrals/${r.id}`, dedupeKey: 'ref:' + r.id + ':' + l.u });
      return { id: r.id, number: r.referral_no };
    });
    return reply.code(201).send(out);
  });

  app.get('/', { schema: { tags: ['referrals'], querystring: z.object({ businessId: uuid, box: z.enum(['sent', 'received', 'all']).default('all'), open: z.coerce.boolean().optional() }) } }, async (req) => {
    req.requireUser(); const q = req.query;
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, q.businessId, ['owner', 'manager', 'sales_rep', 'assistant', 'finance']);
      const w = q.box === 'sent' ? 'r.referring_business_id = $1' : q.box === 'received' ? 'r.receiving_business_id = $1' : '(r.referring_business_id = $1 or r.receiving_business_id = $1)';
      const rows = (await t.query(`${SEL} where ${w} ${q.open ? `and r.stage <> all($2)` : 'and $2::text[] is not null'} order by r.created_at desc limit 300`, [q.businessId, CLOSED])).rows;
      const list = rows.map(r => view(r, r.referring_business_id === q.businessId ? 'referrer' : 'receiver'));
      const won = list.filter(x => x.party === 'referrer' && ['contract_executed', 'payment_received', 'completed'].includes(x.stage)).length;
      return { referrals: list, counts: { sent: list.filter(x => x.party === 'referrer').length, received: list.filter(x => x.party === 'receiver').length, sentThatClosed: won } };
    });
  });

  app.get('/:id', { schema: { tags: ['referrals'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query(`${SEL} where r.id = $1`, [req.params.id])).rows[0];
      if (!r) throw notFound('referral');
      const party = (await t.query('select app.referral_party($1) as p', [r.id])).rows[0].p as 'referrer' | 'receiver' | null;
      if (!party) throw forbidden();
      const ev = (await t.query(`select e.from_stage, e.to_stage, e.note, e.at, p.display_name as actor from referral_events e left join public_people p on p.id = e.actor_user_id where e.referral_id = $1 order by e.at`, [r.id])).rows;
      return { referral: view(r, party), history: ev.map(e => ({ from: e.from_stage, to: e.to_stage, note: e.note, at: e.at, actor: e.actor })) };
    });
  });

  app.post('/:id/stage', { schema: { tags: ['referrals'], params: z.object({ id: uuid }), body: z.object({ stage: z.enum([...STAGES, 'declined', 'lost', 'withdrawn']),
    note: z.string().max(2000).optional(), declineReason: z.string().max(500).optional() }) } }, async (req) => {
    const a = req.requireUser(); const { stage, note } = req.body;
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query('select * from referrals where id = $1 for update', [req.params.id])).rows[0];
      if (!r) throw notFound('referral');
      const party = (await t.query('select app.referral_party($1) as p', [r.id])).rows[0].p;
      if (!party) throw forbidden();
      if (CLOSED.includes(r.stage)) throw bad('referral_closed', 'This referral is closed.');
      if (stage === 'withdrawn') { if (party !== 'referrer') throw forbidden('referrer_only', 'Only the member who sent the referral can withdraw it.'); }
      else {
        if (party !== 'receiver') throw forbidden('receiver_only', 'The receiving member updates the stage.');
        if (stage === 'declined' && r.stage !== 'submitted') throw bad('decline_before_accept', 'A referral can be declined only before it is accepted. Mark it lost instead.');
        if (stage === 'declined' && !req.body.declineReason) throw bad('reason_required', 'Give a reason for declining.');
        const from = STAGES.indexOf(r.stage), to = STAGES.indexOf(stage as typeof STAGES[number]);
        if (to >= 0 && to <= from) throw bad('stage_backwards', 'Stages move forward only.');
        if (to > 0 && r.stage === 'submitted' && stage !== 'accepted') throw bad('accept_first', 'Accept the referral first.');
      }
      await t.query(`update referrals set stage = $2, stage_changed_at = now(), decline_reason = coalesce($3, decline_reason) where id = $1`, [r.id, stage, req.body.declineReason ?? null]);
      await t.query(`insert into referral_events(referral_id, actor_user_id, from_stage, to_stage, note) values ($1,$2,$3,$4,$5)`, [r.id, a.userId, r.stage, stage, note ?? null]);
      // The member who gave the referral earns points when it is accepted and when it closes as business.
      if (stage === 'accepted') await award(t, r.referring_user_id, 'referral_accepted', r.id);
      if (['contract_executed', 'payment_received', 'completed'].includes(stage)) await award(t, r.referring_user_id, 'referral_closed', r.id);
      // When a referral is accepted, the prospect lands in the receiver's private CRM, with details only when permission was recorded.
      if (stage === 'accepted') {
        let contact: string | null = null;
        if (r.prospect_permission && r.prospect_contact_enc) { try { contact = app.crypto.decrypt(r.prospect_contact_enc, 'ref:' + r.id); } catch { contact = null; } }
        const email = contact?.match(/[^\s,;]+@[^\s,;]+\.[a-z]{2,}/i)?.[0] ?? null;
        const phone = contact?.replace(email ?? '', '').match(/\+?[0-9][0-9 ().-]{6,22}[0-9]/)?.[0] ?? null;
        const c = (await t.query(`insert into crm_contacts(business_id, first_name, email, phone, source, source_detail, owner_user_id, created_by) values ($1,$2,$3,$4,'referral',$5,$6,$6) returning id`,
          [r.receiving_business_id, r.prospect_label.slice(0, 80), email, phone, 'Referral ' + r.referral_no, a.userId])).rows[0];
        await t.query('update referrals set receiver_crm_contact_id = $2 where id = $1', [r.id, c.id]);
      }
      const other = party === 'referrer' ? r.receiving_business_id : r.referring_business_id;
      for (const l of (await t.query('select * from app.biz_leads($1) as u', [other])).rows)
        await notify(t, { userId: l.u, event: 'referral.stage', title: `Referral ${r.referral_no} is now ${stage.replace(/_/g, ' ')}`, body: note, link: `/portal/referrals/${r.id}`, dedupeKey: `ref:${r.id}:${stage}:${l.u}` });
      return { ok: true, stage };
    });
  });

  // ---------------------------------------------------------------- Bring Three Businesses
  const b3View = (i: any) => ({ id: i.id, businessName: i.business_name, contactName: i.contact_name, contactEmail: i.contact_email, contactPhone: i.contact_phone,
    preferredChannel: i.preferred_channel, relationship: i.relationship, nextStep: i.next_step, message: i.message, status: i.status, sentAt: i.sent_at,
    credited: !!i.credited_business_id, lastActivityAt: i.last_activity_at, createdAt: i.created_at, repliedAt: i.replied_at, optedOutAt: i.opted_out_at, pausedAt: i.paused_at });
  // Statuses a sponsor records by hand. Application, approval and payment statuses come from the membership records only.
  const SPONSOR_STATUSES = ['invited', 'interested', 'declined', 'invalid'] as const;

  app.get('/bring-three/:businessId', { schema: { tags: ['bring-three'], params: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.businessId, ['owner', 'manager', 'sales_rep', 'assistant']);
      const rows = (await t.query(`select * from bring_three_invites where sponsor_business_id = $1 and status <> 'replaced' order by created_at`, [req.params.businessId])).rows;
      const credited = rows.filter(r => ['approved', 'commitment_accepted', 'first_payment_settled', 'active'].includes(r.status)).length;
      return { invites: rows.map(b3View), goal: 3, credited };
    });
  });

  app.post('/bring-three/:businessId', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } }, schema: { tags: ['bring-three'], params: z.object({ businessId: uuid }), body: z.object({
    businessName: z.string().trim().min(1).max(200), contactName: z.string().max(120).optional(), contactEmail: z.string().email().optional(), contactPhone: z.string().max(30).optional(),
    preferredChannel: z.enum(['email', 'sms', 'in_person', 'phone']).default('in_person'), industryId: z.number().int().optional(), relationship: z.string().max(200).optional(),
    nextStep: z.string().max(300).optional(), message: z.string().max(2000).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      await requireBizRole(t, req.params.businessId, ['owner', 'manager']);
      const open = (await t.query(`select count(*)::int n from bring_three_invites where sponsor_business_id = $1 and status not in ('replaced','declined','expired','invalid')`, [req.params.businessId])).rows[0].n;
      if (open >= 10) throw bad('too_many_open', 'Close out some invitations before adding more.');
      if ((await t.query('select app.b3_suppressed($1, $2) s', [b.contactEmail ?? null, b.contactPhone ?? null])).rows[0].s) throw conflict('do_not_contact', 'This contact asked not to receive invitations from THE NET.');
      const domain = b.contactEmail?.split('@')[1]?.toLowerCase() ?? null;
      const i = (await t.query(`insert into bring_three_invites(sponsor_business_id, sponsor_user_id, business_name, contact_name, contact_email, contact_phone, preferred_channel, industry_id,
        relationship, next_step, message, normalized_domain) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning *`,
        [req.params.businessId, a.userId, b.businessName, b.contactName ?? null, b.contactEmail ?? null, b.contactPhone ?? null, b.preferredChannel, b.industryId ?? null,
          b.relationship ?? null, b.nextStep ?? null, b.message ?? null, domain])).rows[0];
      await t.query(`insert into bring_three_events(invite_id, status, note) values ($1,'draft','Added by sponsor')`, [i.id]);
      return { invite: b3View(i) };
    });
    return reply.code(201).send(out);
  });

  app.post('/bring-three/:businessId/:id/status', { schema: { tags: ['bring-three'], params: z.object({ businessId: uuid, id: uuid }), body: z.object({ status: z.enum(SPONSOR_STATUSES), note: z.string().max(500).optional() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.businessId, ['owner', 'manager']);
      const i = (await t.query('select * from bring_three_invites where id = $1 and sponsor_business_id = $2 for update', [req.params.id, req.params.businessId])).rows[0];
      if (!i) throw notFound('invitation');
      if (['applied', 'approved', 'commitment_accepted', 'first_payment_settled', 'active', 'replaced'].includes(i.status)) throw bad('status_locked', 'This invitation is past the stage a sponsor can change.');
      await t.query(`update bring_three_invites set status = $2, sent_at = case when $2 = 'invited' then coalesce(sent_at, now()) else sent_at end, last_activity_at = now() where id = $1`, [i.id, req.body.status]);
      await t.query(`insert into bring_three_events(invite_id, status, note) values ($1,$2,$3)`, [i.id, req.body.status, req.body.note ?? null]);
      if (['declined', 'invalid'].includes(req.body.status)) await cancelB3Followups(t, i.id);
      return { ok: true };
    });
  });

  // R-06 timing for follow-up tasks, editable per sponsoring business.
  app.get('/bring-three/:businessId/settings', { schema: { tags: ['bring-three'], params: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.businessId, ['owner', 'manager', 'sales_rep', 'assistant']);
      const r = (await t.query('select first_days, final_days from bring_three_settings where business_id = $1', [req.params.businessId])).rows[0];
      const tasks = (await t.query(`select k.id, k.title, k.status, k.due_at, k.dedupe_key from crm_tasks k where k.business_id = $1 and k.origin = 'bring_three' order by k.created_at desc limit 100`, [req.params.businessId])).rows;
      return { firstDays: r?.first_days ?? 3, finalDays: r?.final_days ?? 7, tasks: tasks.map(k => ({ id: k.id, title: k.title, status: k.status, dueAt: k.due_at, inviteId: String(k.dedupe_key ?? '').split(':')[1] ?? null, step: String(k.dedupe_key ?? '').split(':')[2] ?? null })) };
    });
  });
  app.put('/bring-three/:businessId/settings', { schema: { tags: ['bring-three'], params: z.object({ businessId: uuid }), body: z.object({ firstDays: z.number().int().min(1).max(30), finalDays: z.number().int().min(2).max(60) }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    if (b.finalDays <= b.firstDays) throw bad('timing', 'The final follow-up must come after the first.');
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.businessId, ['owner', 'manager']);
      await t.query(`insert into bring_three_settings(business_id, first_days, final_days, updated_by) values ($1,$2,$3,$4)
        on conflict (business_id) do update set first_days = $2, final_days = $3, updated_by = $4, updated_at = now()`, [req.params.businessId, b.firstDays, b.finalDays, a.userId]);
      return { ok: true };
    });
  });
  // The sponsor records a reply, an opt-out, or pauses and resumes follow-ups. A reply or opt-out stops follow-ups and cancels open ones;
  // a reply also adds a task to answer it; an opt-out keeps the contact suppressed for every member.
  app.post('/bring-three/:businessId/:id/followup', { schema: { tags: ['bring-three'], params: z.object({ businessId: uuid, id: uuid }), body: z.object({ action: z.enum(['replied', 'opted_out', 'pause', 'resume']), note: z.string().max(500).optional() }) } }, async (req) => {
    const a = req.requireUser(); const x = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.businessId, ['owner', 'manager']);
      const i = (await t.query('select * from bring_three_invites where id = $1 and sponsor_business_id = $2 for update', [req.params.id, req.params.businessId])).rows[0];
      if (!i) throw notFound('invitation');
      if (x.action === 'replied') {
        if (i.replied_at) throw conflict('already_recorded', 'The reply is already recorded.');
        await t.query('update bring_three_invites set replied_at = now(), last_activity_at = now() where id = $1', [i.id]);
        await t.query(`insert into crm_tasks(business_id, contact_id, title, due_at, assigned_to, origin, dedupe_key, created_by) values ($1,$2,$3, now() + interval '1 day', $4, 'bring_three', $5, $4) on conflict (dedupe_key) do nothing`,
          [i.sponsor_business_id, i.crm_contact_id, `Answer the reply from ${i.business_name} to your Bring Three invitation`, a.userId, `b3:${i.id}:reply`]);
      } else if (x.action === 'opted_out') {
        if (i.opted_out_at) throw conflict('already_recorded', 'The opt-out is already recorded.');
        await t.query('update bring_three_invites set opted_out_at = now(), last_activity_at = now() where id = $1', [i.id]);
        if (i.contact_email || i.contact_phone) {
          if (i.contact_email && !(await t.query('select app.b3_suppressed($1, null) s', [i.contact_email])).rows[0].s)
            await t.query('insert into bring_three_suppressions(email, invite_id, created_by) values ($1,$2,$3)', [i.contact_email, i.id, a.userId]);
          if (i.contact_phone && !(await t.query('select app.b3_suppressed(null, $1) s', [i.contact_phone])).rows[0].s)
            await t.query('insert into bring_three_suppressions(phone, invite_id, created_by) values (app.b3_digits($1),$2,$3)', [i.contact_phone, i.id, a.userId]);
        }
      } else if (x.action === 'pause') {
        if (i.paused_at) throw conflict('already_paused', 'Follow-ups are already paused.');
        await t.query('update bring_three_invites set paused_at = now() where id = $1', [i.id]);
      } else {
        if (!i.paused_at) throw conflict('not_paused', 'Follow-ups are not paused.');
        if (i.opted_out_at) throw conflict('opted_out', 'This contact opted out.');
        await t.query('update bring_three_invites set paused_at = null where id = $1', [i.id]);
      }
      if (x.action !== 'resume') await cancelB3Followups(t, i.id);
      await t.query(`insert into bring_three_events(invite_id, status, note) values ($1,$2,$3)`, [i.id, 'followup_' + x.action, x.note ?? null]);
      return { ok: true };
    });
  });
};
