import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { bad, notFound, forbidden } from '../../lib/errors.js';
import { requireActiveMember, requirePerm } from '../../lib/guard.js';
import { notify } from '../../lib/notify.js';
import { audit } from '../../lib/audit.js';
import type { Tx } from '../../db.js';
import { wordingCheck } from '../../lib/acknowledgment.js';

// Board portal, committees, member recognition, credentials, government affairs, group buying, ad manager,
// and the association revenue ledger with monthly statements. Nothing here takes or moves money.
const uuid = z.string().uuid();
const https = z.string().regex(/^https:\/\//).max(500);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const AWARD_CATEGORIES = ['Business Impact Leader', 'Top Business Connector', 'Community Contributor', 'Outstanding Referral Partner',
  'Industry Collaboration Leader', 'Member Spotlight of the Month', 'Emerging Business Leader', 'Outstanding Event Organizer'] as const;
export const CREDENTIAL_KINDS = ['Business license', 'Contractor license', 'Professional license', 'General liability insurance', 'Workers compensation insurance', 'Bond', 'Certification', 'Company registration'] as const;
export const POLICY_STAGES = ['Introduced', 'In committee', 'Passed one chamber', 'Passed', 'Enacted', 'Failed', 'Withdrawn', 'Proposed rule', 'Final rule', 'Public hearing'] as const;
const LEDGER_CATS = ['dues', 'joining', 'events', 'sponsorship', 'advertising', 'courses', 'donations', 'other'] as const;

async function boardOk(t: Tx) { return (await t.query('select app.board_ok() x')).rows[0].x as boolean; }
async function perm(t: Tx, p: string) { return (await t.query('select app.has_perm($1) x', [p])).rows[0].x as boolean; }
const ym = (d = new Date()) => d.toISOString().slice(0, 7);

/** Fee on a fee basis: a flat rate, or marginal tiers when tiers are set. Amounts are integer cents. */
export function feeFor(amount: number, basis: { rate_pct: number | string; tiers: { upToCents: number | null; ratePct: number }[] }) {
  if (amount <= 0) return 0;
  if (basis.tiers?.length) {
    let fee = 0; let prev = 0;
    for (const x of basis.tiers) {
      const top = x.upToCents ?? Infinity;
      fee += Math.max(0, Math.min(amount, top) - prev) * Number(x.ratePct) / 100;
      prev = top; if (amount <= top) break;
    }
    return Math.round(fee);
  }
  return Math.round(amount * Number(basis.rate_pct) / 100);
}

// RR-124: spotlight, communities and products added (S25-0340, S25-0342, S25-0343).
export const AD_SLOTS = ['home', 'feed', 'events', 'directory_footer', 'newsletter', 'spotlight', 'communities', 'products'] as const;
export const governanceRoutes: FastifyPluginAsyncZod = async (app) => {
  // ================================================================ board portal
  app.get('/board', { schema: { tags: ['governance'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (!(await boardOk(t))) throw forbidden('board_only', 'The board portal is open to board members.');
      const seats = (await t.query(`select s.user_id, s.title, to_char(s.term_start,'YYYY-MM-DD') term_start, to_char(s.term_end,'YYYY-MM-DD') term_end, s.active, p.display_name
        from board_seats s join public_people p on p.id = s.user_id order by s.active desc, p.display_name`)).rows;
      const meetings = (await t.query('select * from board_meetings order by meets_at desc limit 50')).rows;
      const motions = (await t.query('select * from motions order by created_at desc limit 200')).rows;
      const mine = new Map((await t.query(`select motion_id, kind from motion_participation where user_id = $1`, [a.userId])).rows.map(r => [r.motion_id, r.kind]));
      const out = [];
      for (const m of motions) {
        const tl = m.status === 'draft' ? null : (await t.query('select * from app.motion_tally($1)', [m.id])).rows[0];
        const roll = m.method === 'roll_call' && m.status === 'closed'
          ? (await t.query('select v.choice, p.display_name from motion_roll_votes v join public_people p on p.id = v.user_id where v.motion_id = $1 order by p.display_name', [m.id])).rows : null;
        out.push({ id: m.id, meetingId: m.meeting_id, text: m.text, method: m.method, majority: m.majority, quorum: m.quorum, eligible: m.voters.length, canVote: m.voters.includes(a.userId),
          status: m.status, closesAt: m.closes_at, result: m.result, certifiedAt: m.certified_at, myStatus: mine.get(m.id) ?? null, tally: tl, roll });
      }
      return { seats: seats.map(s => ({ userId: s.user_id, name: s.display_name, title: s.title, termStart: s.term_start, termEnd: s.term_end, active: s.active })),
        meetings: meetings.map(m => ({ id: m.id, title: m.title, meetsAt: m.meets_at, location: m.location, agenda: m.agenda, packetUrls: m.packet_urls, minutes: m.minutes, minutesApprovedAt: m.minutes_approved_at })),
        motions: out };
    });
  });
  app.put('/board/seats/:userId', { schema: { tags: ['governance'], params: z.object({ userId: uuid }), body: z.object({ title: z.string().trim().min(2).max(80).default('Director'),
    termStart: isoDate.optional(), termEnd: isoDate.nullable().optional(), active: z.boolean().default(true) }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'board.manage');
      await t.query(`insert into board_seats(user_id, title, term_start, term_end, active) values ($1,$2,coalesce($3::date,current_date),$4,$5)
        on conflict (association_id, user_id) do update set title = excluded.title, term_start = coalesce($3::date, board_seats.term_start), term_end = excluded.term_end, active = excluded.active`,
        [req.params.userId, b.title, b.termStart ?? null, b.termEnd ?? null, b.active]);
      await audit(t, { actor: a.userId, action: 'board.seat_set', targetType: 'user', targetId: req.params.userId, detail: b });
      return { ok: true };
    });
  });
  app.post('/board/meetings', { schema: { tags: ['governance'], body: z.object({ title: z.string().trim().min(3).max(160), meetsAt: z.string().datetime({ offset: true }),
    location: z.string().max(300).optional(), agenda: z.string().trim().min(3).max(10000), packetUrls: z.array(https).max(20).default([]) }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'board.manage');
      return (await t.query('insert into board_meetings(title, meets_at, location, agenda, packet_urls, created_by) values ($1,$2,$3,$4,$5,$6) returning id',
        [b.title, b.meetsAt, b.location ?? null, b.agenda, b.packetUrls, a.userId])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.patch('/board/meetings/:id', { schema: { tags: ['governance'], params: z.object({ id: uuid }), body: z.object({ agenda: z.string().min(3).max(10000).optional(),
    packetUrls: z.array(https).max(20).optional(), minutes: z.string().max(50000).optional(), approveMinutes: z.boolean().optional() }) } }, async (req) => {
    req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'board.manage');
      const m = (await t.query('select * from board_meetings where id = $1', [req.params.id])).rows[0];
      if (!m) throw notFound('meeting');
      if (m.minutes_approved_at && b.minutes !== undefined) throw bad('minutes_locked', 'Approved minutes cannot be changed.');
      await t.query(`update board_meetings set agenda = coalesce($2, agenda), packet_urls = coalesce($3, packet_urls), minutes = coalesce($4, minutes),
        minutes_approved_at = case when $5 and coalesce($4, minutes) is not null then now() else minutes_approved_at end where id = $1`,
        [m.id, b.agenda ?? null, b.packetUrls ?? null, b.minutes ?? null, !!b.approveMinutes]);
      return { ok: true };
    });
  });
  app.post('/board/motions', { schema: { tags: ['governance'], body: z.object({ meetingId: uuid.optional(), text: z.string().trim().min(5).max(4000), method: z.enum(['secret', 'roll_call']),
    majority: z.enum(['simple', 'two_thirds']).default('simple'), quorum: z.number().int().min(1), voters: z.array(uuid).min(1).max(100).optional(), closesAt: z.string().datetime({ offset: true }).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'board.manage');
      const seats = (await t.query(`select user_id from board_seats where active and (term_end is null or term_end >= current_date)`)).rows.map(r => r.user_id as string);
      const voters = b.voters ?? seats;
      if (voters.some(v => !seats.includes(v))) throw bad('not_on_board', 'Every voter must hold an active board seat.');
      if (b.quorum > voters.length) throw bad('quorum_too_high', 'Quorum cannot exceed the number of eligible voters.');
      return (await t.query('insert into motions(meeting_id, text, method, majority, quorum, voters, closes_at, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id',
        [b.meetingId ?? null, b.text, b.method, b.majority, b.quorum, voters, b.closesAt ?? null, a.userId])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.post('/board/motions/:id/open', { schema: { tags: ['governance'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'board.manage');
      const m = (await t.query(`update motions set status = 'open' where id = $1 and status = 'draft' returning *`, [req.params.id])).rows[0];
      if (!m) throw bad('not_draft');
      for (const v of m.voters) await notify(t, { userId: v, event: 'board.motion', title: 'A board motion is open for your vote', body: m.text.slice(0, 160), link: '/portal/governance?tab=board', dedupeKey: 'mo:' + m.id + ':' + v });
      return { ok: true };
    });
  });
  app.post('/board/motions/:id/vote', { schema: { tags: ['governance'], params: z.object({ id: uuid }), body: z.object({ choice: z.enum(['yes', 'no', 'abstain', 'recuse']) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const m = (await t.query('select * from motions where id = $1', [req.params.id])).rows[0];
      if (!m) throw notFound('motion');
      if (m.status !== 'open') throw bad('voting_closed');
      if (m.closes_at && new Date(m.closes_at) < new Date()) throw bad('voting_closed');
      if (!m.voters.includes(a.userId)) throw forbidden('not_eligible');
      const done = (await t.query('select 1 from motion_participation where motion_id = $1 and user_id = $2', [m.id, a.userId])).rowCount;
      if (done) throw bad('already_voted');
      const choice = req.body.choice;
      await t.query('insert into motion_participation(motion_id, user_id, kind) values ($1,$2,$3)', [m.id, a.userId, choice === 'recuse' ? 'recused' : 'voted']);
      if (choice !== 'recuse') {
        if (m.method === 'secret') await t.query('insert into motion_ballots(motion_id, choice) values ($1,$2)', [m.id, choice]);
        else await t.query('insert into motion_roll_votes(motion_id, user_id, choice) values ($1,$2,$3)', [m.id, a.userId, choice]);
      }
      return { ok: true };
    });
  });
  app.post('/board/motions/:id/close', { schema: { tags: ['governance'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'board.manage');
      const m = (await t.query('select * from motions where id = $1 and status = $2', [req.params.id, 'open'])).rows[0];
      if (!m) throw bad('not_open');
      const tl = (await t.query('select * from app.motion_tally($1)', [m.id])).rows[0];
      const decisive = tl.yes + tl.no;
      const result = tl.cast_count < m.quorum ? 'no_quorum' : (m.majority === 'two_thirds' ? tl.yes * 3 >= decisive * 2 && tl.yes > 0 : tl.yes > tl.no) ? 'passed' : 'failed';
      await t.query(`update motions set status = 'closed', result = $2, yes = $3, no = $4, abstain = $5, cast_count = $6 where id = $1`, [m.id, result, tl.yes, tl.no, tl.abstain, tl.cast_count]);
      return { result, tally: tl };
    });
  });
  app.post('/board/motions/:id/certify', { schema: { tags: ['governance'], params: z.object({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'board.manage');
      const m = (await t.query(`update motions set certified_by = $2, certified_at = now() where id = $1 and status = 'closed' and certified_at is null returning result`, [req.params.id, a.userId])).rows[0];
      if (!m) throw bad('not_closed', 'Only a closed, uncertified motion can be certified.');
      await audit(t, { actor: a.userId, action: 'board.motion_certified', targetType: 'motion', targetId: req.params.id, detail: { result: m.result } });
      return { ok: true, result: m.result };
    });
  });

  // ================================================================ committees
  app.get('/committees', { schema: { tags: ['governance'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const ok = (await t.query(`select app.active_member() or app.has_perm('committees.manage') x`)).rows[0].x;
      if (!ok) throw forbidden('membership_required');
      const rows = (await t.query(`select c.*, (select coalesce(json_agg(json_build_object('userId', m.user_id, 'name', p.display_name, 'role', m.role) order by m.role, p.display_name), '[]')
        from committee_members m join public_people p on p.id = m.user_id where m.committee_id = c.id) members, app.committee_member(c.id) mine from committees c order by c.status, c.name`)).rows;
      return { committees: rows.map(c => ({ id: c.id, name: c.name, charter: c.charter, status: c.status, members: c.members, mine: c.mine })) };
    });
  });
  app.post('/committees', { schema: { tags: ['governance'], body: z.object({ name: z.string().trim().min(2).max(120), charter: z.string().trim().min(10).max(4000), chairUserId: uuid.optional() }) } }, async (req, reply) => {
    req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'committees.manage');
      const c = (await t.query('insert into committees(name, charter, chair_user_id) values ($1,$2,$3) returning id', [b.name, b.charter, b.chairUserId ?? null])).rows[0];
      if (b.chairUserId) await t.query(`insert into committee_members(committee_id, user_id, role) values ($1,$2,'chair')`, [c.id, b.chairUserId]);
      return c;
    });
    return reply.code(201).send(out);
  });
  app.put('/committees/:id/members/:userId', { schema: { tags: ['governance'], params: z.object({ id: uuid, userId: uuid }), body: z.object({ role: z.enum(['chair', 'member', 'remove']) }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'committees.manage');
      if (req.body.role === 'remove') await t.query('delete from committee_members where committee_id = $1 and user_id = $2', [req.params.id, req.params.userId]);
      else await t.query('insert into committee_members(committee_id, user_id, role) values ($1,$2,$3) on conflict (committee_id, user_id) do update set role = excluded.role', [req.params.id, req.params.userId, req.body.role]);
      return { ok: true };
    });
  });
  app.get('/committees/:id/records', { schema: { tags: ['governance'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const ok = (await t.query(`select app.committee_member($1) or app.board_ok() or app.has_perm('committees.manage') x`, [req.params.id])).rows[0].x;
      if (!ok) throw forbidden('committee_only');
      const rows = (await t.query(`select r.*, p.display_name author from committee_records r join public_people p on p.id = r.author_user_id where committee_id = $1 order by coalesce(meets_on, created_at::date) desc, created_at desc`, [req.params.id])).rows;
      return { records: rows.map(r => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, meetsOn: r.meets_on, author: r.author, createdAt: r.created_at })) };
    });
  });
  app.post('/committees/:id/records', { schema: { tags: ['governance'], params: z.object({ id: uuid }), body: z.object({ kind: z.enum(['agenda', 'minutes', 'report', 'decision']),
    title: z.string().trim().min(3).max(160), body: z.string().trim().min(3).max(20000), meetsOn: isoDate.optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      const ok = (await t.query(`select app.committee_member($1) or app.has_perm('committees.manage') x`, [req.params.id])).rows[0].x;
      if (!ok) throw forbidden('committee_only');
      return (await t.query('insert into committee_records(committee_id, kind, title, body, meets_on, author_user_id) values ($1,$2,$3,$4,$5,$6) returning id', [req.params.id, b.kind, b.title, b.body, b.meetsOn ?? null, a.userId])).rows[0];
    });
    return reply.code(201).send(out);
  });

  // ================================================================ member recognition
  app.get('/awards', { schema: { tags: ['governance'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const mgr = await perm(t, 'awards.manage');
      if (!mgr) await requireActiveMember(t);
      const rows = (await t.query(`select r.*, p.display_name honoree, (select count(*)::int from award_nominations n where n.award_id = r.id) noms,
        exists (select 1 from award_conflicts c where c.award_id = r.id and c.user_id = $1) conflicted from recognition_awards r left join public_people p on p.id = r.honoree_user_id order by r.created_at desc`, [a.userId])).rows;
      return { categories: AWARD_CATEGORIES, awards: rows.map(r => {
        const shown = r.status === 'decided' && (r.honoree_public === true || mgr || r.honoree_user_id === a.userId);
        return { id: r.id, category: r.category, title: r.title, criteria: r.criteria, period: r.period, status: r.status, nominationsClose: r.nominations_close,
          honoree: shown ? r.honoree : null, honoreeIsMe: r.honoree_user_id === a.userId, honoreePublic: r.honoree_public, needsMyConsent: r.honoree_user_id === a.userId && r.honoree_public === null,
          nominations: mgr ? r.noms : undefined, conflicted: r.conflicted };
      }) };
    });
  });
  app.post('/awards', { schema: { tags: ['governance'], body: z.object({ category: z.enum(AWARD_CATEGORIES), title: z.string().trim().min(3).max(160), criteria: z.string().trim().min(10).max(4000),
    period: z.string().trim().min(3).max(40), nominationsClose: isoDate.optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'awards.manage');
      return (await t.query('insert into recognition_awards(category, title, criteria, period, nominations_close, created_by) values ($1,$2,$3,$4,$5,$6) returning id', [b.category, b.title, b.criteria, b.period, b.nominationsClose ?? null, a.userId])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.post('/awards/:id/nominate', { schema: { tags: ['governance'], params: z.object({ id: uuid }), body: z.object({ nomineeUserId: uuid, reason: z.string().trim().min(20).max(2000) }) } }, async (req, reply) => {
    const a = req.requireUser();
    if (req.body.nomineeUserId === a.userId) throw bad('self_nomination', 'Self-nominations are not accepted.');
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      const r = (await t.query('select status from recognition_awards where id = $1', [req.params.id])).rows[0];
      if (!r) throw notFound('award');
      if (r.status !== 'nominations') throw bad('nominations_closed');
      const n = await t.query('insert into award_nominations(award_id, nominee_user_id, nominator_user_id, reason) values ($1,$2,$3,$4) on conflict do nothing returning id', [req.params.id, req.body.nomineeUserId, a.userId, req.body.reason]);
      if (!n.rowCount) throw bad('already_nominated');
      return n.rows[0];
    });
    return reply.code(201).send(out);
  });
  app.post('/awards/:id/conflict', { schema: { tags: ['governance'], params: z.object({ id: uuid }), body: z.object({ note: z.string().max(500).optional() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await t.query('insert into award_conflicts(award_id, user_id, note) values ($1,$2,$3) on conflict do nothing', [req.params.id, a.userId, req.body.note ?? null]);
      return { ok: true };
    });
  });
  app.get('/awards/:id/nominations', { schema: { tags: ['governance'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'awards.manage');
      const rows = (await t.query(`select n.nominee_user_id, p.display_name nominee, count(*)::int n, json_agg(json_build_object('reason', n.reason, 'by', q.display_name) order by n.created_at) reasons
        from award_nominations n join public_people p on p.id = n.nominee_user_id join public_people q on q.id = n.nominator_user_id where n.award_id = $1 group by 1, 2 order by n desc`, [req.params.id])).rows;
      return { nominees: rows.map(r => ({ userId: r.nominee_user_id, name: r.nominee, count: r.n, reasons: r.reasons })) };
    });
  });
  app.post('/awards/:id/status', { schema: { tags: ['governance'], params: z.object({ id: uuid }), body: z.object({ status: z.enum(['review', 'closed']) }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'awards.manage');
      await t.query('update recognition_awards set status = $2 where id = $1', [req.params.id, req.body.status]);
      return { ok: true };
    });
  });
  app.post('/awards/:id/decide', { schema: { tags: ['governance'], params: z.object({ id: uuid }), body: z.object({ honoreeUserId: uuid, reason: z.string().trim().min(10).max(2000) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'awards.manage');
      const r = (await t.query('select * from recognition_awards where id = $1 for update', [req.params.id])).rows[0];
      if (!r) throw notFound('award');
      if (r.status === 'decided') throw bad('already_decided');
      if ((await t.query('select 1 from award_conflicts where award_id = $1 and user_id = $2', [r.id, a.userId])).rowCount) throw forbidden('conflict_declared', 'You declared a conflict on this award.');
      if ((await t.query('select 1 from award_nominations where award_id = $1 and nominator_user_id = $2 and nominee_user_id = $3', [r.id, a.userId, req.body.honoreeUserId])).rowCount)
        throw forbidden('nominator_cannot_decide', 'You nominated this member, so another reviewer must record the decision.');
      if (req.body.honoreeUserId === a.userId) throw forbidden('self_decision');
      if (!(await t.query('select 1 from award_nominations where award_id = $1 and nominee_user_id = $2', [r.id, req.body.honoreeUserId])).rowCount) throw bad('not_nominated', 'Choose from the nominated members.');
      await t.query(`update recognition_awards set status = 'decided', honoree_user_id = $2, decision_reason = $3, decided_by = $4, decided_at = now() where id = $1`, [r.id, req.body.honoreeUserId, req.body.reason, a.userId]);
      await notify(t, { userId: req.body.honoreeUserId, event: 'award.update', title: `You were selected for ${r.title}`, body: 'Choose whether your recognition appears to members.', link: '/portal/governance?tab=recognition', dedupeKey: 'aw:' + r.id });
      await audit(t, { actor: a.userId, action: 'award.decided', targetType: 'award', targetId: r.id, detail: { honoree: req.body.honoreeUserId } });
      return { ok: true };
    });
  });
  app.post('/awards/:id/consent', { schema: { tags: ['governance'], params: z.object({ id: uuid }), body: z.object({ public: z.boolean() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query('update recognition_awards set honoree_public = $3 where id = $1 and honoree_user_id = $2 returning id', [req.params.id, a.userId, req.body.public])).rows[0];
      if (!r) throw forbidden();
      return { ok: true };
    });
  });

  // ================================================================ credentials
  app.get('/credentials', { schema: { tags: ['governance'], querystring: z.object({ businessId: uuid.optional(), queue: z.coerce.boolean().default(false) }) } }, async (req) => {
    req.requireUser(); const q = req.query;
    return app.db.tx(req.ctx(), async t => {
      if (q.queue) await requirePerm(req, t, 'credentials.verify');
      const rows = (await t.query(`select c.*, to_char(c.expires_on,'YYYY-MM-DD') exp, b.display_name biz, app.in_biz(c.business_id) mine from credentials c join businesses b on b.id = c.business_id
        where ($1::uuid is null or c.business_id = $1) and (not $2 or c.status = 'submitted') order by c.created_at desc limit 200`, [q.businessId ?? null, q.queue])).rows;
      const verifier = await perm(t, 'credentials.verify');
      return { kinds: CREDENTIAL_KINDS, credentials: rows.map(c => ({ id: c.id, businessId: c.business_id, business: c.biz, kind: c.kind, issuer: c.issuer, numberLast4: c.mine || verifier ? c.number_last4 : null,
        expiresOn: c.exp, expired: !!c.exp && c.exp < new Date().toISOString().slice(0, 10), status: c.status, verifyUrl: c.mine || verifier ? c.verify_url : null, showOnProfile: c.show_on_profile, reviewNote: c.mine || verifier ? c.review_note : null, reviewedAt: c.reviewed_at })) };
    });
  });
  app.post('/credentials', { schema: { tags: ['governance'], body: z.object({ businessId: uuid, kind: z.enum(CREDENTIAL_KINDS), issuer: z.string().trim().min(2).max(160), number: z.string().trim().min(2).max(80).optional(),
    expiresOn: isoDate.optional(), verifyUrl: https.optional(), evidenceMediaId: uuid.optional(), showOnProfile: z.boolean().default(true) }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      if (!(await t.query('select app.biz_manage($1) x', [b.businessId])).rows[0].x) throw forbidden();
      const r = (await t.query(`insert into credentials(business_id, kind, issuer, number_last4, expires_on, verify_url, evidence_media_id, show_on_profile, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
        [b.businessId, b.kind, b.issuer, b.number ? b.number.replace(/[^A-Za-z0-9]/g, '').slice(-4) || null : null, b.expiresOn ?? null, b.verifyUrl ?? null, b.evidenceMediaId ?? null, b.showOnProfile, a.userId])).rows[0];
      if (b.number) await t.query('update credentials set number_enc = $2 where id = $1', [r.id, app.crypto.encrypt(b.number, 'cred:' + r.id)]);
      return r;
    });
    return reply.code(201).send(out);
  });
  app.get('/credentials/:id/number', { schema: { tags: ['governance'], params: z.object({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const c = (await t.query('select id, number_enc, business_id, app.in_biz(business_id) mine from credentials where id = $1', [req.params.id])).rows[0];
      if (!c) throw notFound('credential');
      if (!c.mine) await requirePerm(req, t, 'credentials.verify');
      if (!c.mine) await audit(t, { actor: a.userId, action: 'credential.number_viewed', targetType: 'credential', targetId: c.id });
      return { number: c.number_enc ? app.crypto.decrypt(c.number_enc, 'cred:' + c.id) : null };
    });
  });
  app.post('/credentials/:id/review', { schema: { tags: ['governance'], params: z.object({ id: uuid }), body: z.object({ decision: z.enum(['verified', 'rejected']), note: z.string().trim().min(3).max(1000) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'credentials.verify');
      const c = (await t.query('select * from credentials where id = $1', [req.params.id])).rows[0];
      if (!c) throw notFound('credential');
      if (c.created_by === a.userId || (await t.query('select app.in_biz($1) x', [c.business_id])).rows[0].x) throw forbidden('own_credential', 'Another reviewer must verify your own credential.');
      if (c.status !== 'submitted') throw bad('not_pending');
      if (req.body.decision === 'verified' && c.expires_on && new Date(c.expires_on) < new Date()) throw bad('expired', 'The credential has expired.');
      await t.query('update credentials set status = $2, review_note = $3, reviewed_by = $4, reviewed_at = now() where id = $1', [c.id, req.body.decision, req.body.note, a.userId]);
      await notify(t, { userId: c.created_by, event: 'credential.update', title: `Your ${c.kind.toLowerCase()} was ${req.body.decision}`, body: req.body.note, link: '/portal/governance?tab=credentials', dedupeKey: 'cr:' + c.id });
      return { ok: true };
    });
  });
  app.post('/credentials/:id/withdraw', { schema: { tags: ['governance'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await t.query(`update credentials set status = 'withdrawn' where id = $1 and app.biz_manage(business_id) returning id`, [req.params.id]);
      if (!r.rowCount) throw forbidden();
      return { ok: true };
    });
  });

  // ================================================================ government affairs
  app.get('/policy', { schema: { tags: ['governance'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const mgr = await perm(t, 'policy.manage');
      if (!mgr) await requireActiveMember(t);
      const approver = mgr && await perm(t, 'policy.approve');
      const rows = (await t.query(`select *, to_char(meeting_on,'YYYY-MM-DD') mo, to_char(comment_closes_on,'YYYY-MM-DD') cc from policy_items where not removed order by checked_at desc limit 200`)).rows;
      const f = (await t.query('select topics from policy_follows where user_id = $1', [a.userId])).rows[0];
      return { stages: POLICY_STAGES, following: f?.topics ?? [], items: rows.map(p => ({ id: p.id, jurisdiction: p.jurisdiction, ident: p.ident, title: p.title, stage: p.stage, officialUrl: p.official_url,
        summary: p.summary, topics: p.topics, meetingOn: p.mo, commentClosesOn: p.cc, checkedAt: p.checked_at,
        position: p.position_status === 'approved' || mgr ? p.position : null, positionStatus: mgr ? p.position_status : (p.position_status === 'approved' ? 'approved' : 'none'),
        positionWrittenByMe: mgr && p.position_status === 'draft' ? (p.position_drafted_by ?? p.created_by) === a.userId : false,
        canApprovePosition: approver && p.position_status === 'draft' && (p.position_drafted_by ?? p.created_by) !== a.userId })) };
    });
  });
  const policyBody = z.object({ jurisdiction: z.string().trim().min(2).max(80), ident: z.string().trim().min(1).max(60), title: z.string().trim().min(3).max(200), stage: z.enum(POLICY_STAGES),
    officialUrl: https, summary: z.string().trim().min(10).max(6000), topics: z.array(z.string().trim().toLowerCase().min(2).max(40)).max(10).default([]),
    meetingOn: isoDate.optional(), commentClosesOn: isoDate.optional(), position: z.string().max(6000).optional() });
  app.post('/policy', { schema: { tags: ['governance'], body: policyBody } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'policy.manage');
      const r = (await t.query(`insert into policy_items(jurisdiction, ident, title, stage, official_url, summary, topics, meeting_on, comment_closes_on, position, position_status, created_by, position_drafted_by)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id`, [b.jurisdiction, b.ident, b.title, b.stage, b.officialUrl, b.summary, b.topics, b.meetingOn ?? null, b.commentClosesOn ?? null,
        b.position ?? null, b.position ? 'draft' : 'none', a.userId, b.position ? a.userId : null])).rows[0];
      const followers = (await t.query('select app.policy_followers($1::text[]) user_id', [b.topics])).rows;
      for (const f of followers) await notify(t, { userId: f.user_id, event: 'policy.update', title: `${b.ident}: ${b.title}`, body: `${b.jurisdiction} · ${b.stage}`, link: '/portal/governance?tab=policy', dedupeKey: 'pol:' + r.id + ':' + f.user_id });
      return r;
    });
    return reply.code(201).send(out);
  });
  app.patch('/policy/:id', { schema: { tags: ['governance'], params: z.object({ id: uuid }), body: policyBody.partial().extend({ removed: z.boolean().optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'policy.manage');
      const p = (await t.query('select * from policy_items where id = $1', [req.params.id])).rows[0];
      if (!p) throw notFound('policy');
      const posChanged = b.position !== undefined && b.position !== p.position;
      await t.query(`update policy_items set jurisdiction = coalesce($2, jurisdiction), ident = coalesce($3, ident), title = coalesce($4, title), stage = coalesce($5, stage), official_url = coalesce($6, official_url),
        summary = coalesce($7, summary), topics = coalesce($8, topics), meeting_on = coalesce($9, meeting_on), comment_closes_on = coalesce($10, comment_closes_on),
        position = case when $11 then $12 else position end, position_status = case when $11 then (case when $12::text is null or $12 = '' then 'none' else 'draft' end) else position_status end,
        position_approved_by = case when $11 then null else position_approved_by end, position_drafted_by = case when $11 then $14::uuid else position_drafted_by end,
        removed = coalesce($13, removed), checked_at = now() where id = $1`,
        [p.id, b.jurisdiction ?? null, b.ident ?? null, b.title ?? null, b.stage ?? null, b.officialUrl ?? null, b.summary ?? null, b.topics ?? null, b.meetingOn ?? null, b.commentClosesOn ?? null, posChanged, b.position ?? null, b.removed ?? null, a.userId]);
      return { ok: true };
    });
  });
  app.post('/policy/:id/approve-position', { schema: { tags: ['governance'], params: z.object({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'policy.approve');
      const p = (await t.query('select * from policy_items where id = $1', [req.params.id])).rows[0];
      if (!p || p.position_status !== 'draft') throw bad('no_draft_position');
      if ((p.position_drafted_by ?? p.created_by) === a.userId) throw bad('second_approver_required', 'You wrote this position, so another administrator has to approve it.');
      await t.query(`update policy_items set position_status = 'approved', position_approved_by = $2, position_approved_at = now() where id = $1`, [p.id, a.userId]);
      await audit(t, { actor: a.userId, action: 'policy.position_approved', targetType: 'policy', targetId: p.id });
      return { ok: true };
    });
  });
  app.put('/policy/follow', { schema: { tags: ['governance'], body: z.object({ topics: z.array(z.string().trim().toLowerCase().min(2).max(40)).max(20) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await t.query('insert into policy_follows(user_id, topics) values ($1,$2) on conflict (association_id, user_id) do update set topics = excluded.topics', [a.userId, req.body.topics]);
      return { ok: true };
    });
  });

  // ================================================================ group buying
  app.get('/group-buys', { schema: { tags: ['governance'], querystring: z.object({ businessId: uuid.optional() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const mgr = await perm(t, 'groupbuy.manage');
      if (!mgr) await requireActiveMember(t);
      const rows = (await t.query('select * from group_buys order by created_at desc limit 100')).rows;
      const out = [];
      for (const g of rows) {
        const offers = (await t.query('select * from group_buy_offers where group_buy_id = $1 order by unit_price_cents', [g.id])).rows;
        const mine = req.query.businessId ? (await t.query('select qty, note, accepted_final from group_buy_interest where group_buy_id = $1 and business_id = $2', [g.id, req.query.businessId])).rows[0] ?? null : null;
        const live = mgr ? Number((await t.query('select coalesce(sum(qty),0)::int n from group_buy_interest where group_buy_id = $1', [g.id])).rows[0].n) : undefined;
        out.push({ id: g.id, title: g.title, item: g.item, unit: g.unit, details: g.details, interestClosesOn: g.interest_closes_on, status: g.status,
          publishedTotal: g.published_total, publishedTotalAt: g.published_total_at, currentTotal: live, finalOfferId: g.final_offer_id,
          offers: offers.map(o => ({ id: o.id, supplier: o.supplier, unitPriceCents: Number(o.unit_price_cents), minQty: o.min_qty, deliveryTerms: o.delivery_terms, validUntil: o.valid_until })), mine });
      }
      return { groupBuys: out };
    });
  });
  app.post('/group-buys', { schema: { tags: ['governance'], body: z.object({ title: z.string().trim().min(3).max(120), item: z.string().trim().min(2).max(160), unit: z.string().trim().min(1).max(30),
    details: z.string().max(4000).optional(), interestClosesOn: isoDate.optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'groupbuy.manage');
      return (await t.query('insert into group_buys(title, item, unit, details, interest_closes_on, created_by) values ($1,$2,$3,$4,$5,$6) returning id', [b.title, b.item, b.unit, b.details ?? null, b.interestClosesOn ?? null, a.userId])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.put('/group-buys/:id/interest', { schema: { tags: ['governance'], params: z.object({ id: uuid }), body: z.object({ businessId: uuid, qty: z.number().int().min(0).max(1000000), note: z.string().max(500).optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      if (!(await t.query('select app.biz_manage($1) x', [b.businessId])).rows[0].x) throw forbidden();
      const g = (await t.query('select status from group_buys where id = $1', [req.params.id])).rows[0];
      if (!g) throw notFound('group_buy');
      if (g.status !== 'open') throw bad('not_open');
      if (b.qty === 0) await t.query('delete from group_buy_interest where group_buy_id = $1 and business_id = $2', [req.params.id, b.businessId]);
      else await t.query(`insert into group_buy_interest(group_buy_id, business_id, qty, note, updated_by) values ($1,$2,$3,$4,$5)
        on conflict (group_buy_id, business_id) do update set qty = excluded.qty, note = excluded.note, updated_by = excluded.updated_by, updated_at = now()`, [req.params.id, b.businessId, b.qty, b.note ?? null, a.userId]);
      return { ok: true };
    });
  });
  app.post('/group-buys/:id/publish-total', { schema: { tags: ['governance'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'groupbuy.manage');
      const n = Number((await t.query('select coalesce(sum(qty),0)::int n from group_buy_interest where group_buy_id = $1', [req.params.id])).rows[0].n);
      await t.query('update group_buys set published_total = $2, published_total_at = now() where id = $1', [req.params.id, n]);
      return { total: n };
    });
  });
  app.post('/group-buys/:id/offers', { schema: { tags: ['governance'], params: z.object({ id: uuid }), body: z.object({ supplier: z.string().trim().min(2).max(120), unitPriceCents: z.number().int().positive(),
    minQty: z.number().int().min(1).default(1), deliveryTerms: z.string().trim().min(3).max(300), validUntil: isoDate.optional() }) } }, async (req, reply) => {
    req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'groupbuy.manage');
      return (await t.query('insert into group_buy_offers(group_buy_id, supplier, unit_price_cents, min_qty, delivery_terms, valid_until) values ($1,$2,$3,$4,$5,$6) returning id', [req.params.id, b.supplier, b.unitPriceCents, b.minQty, b.deliveryTerms, b.validUntil ?? null])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.post('/group-buys/:id/final', { schema: { tags: ['governance'], params: z.object({ id: uuid }), body: z.object({ offerId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'groupbuy.manage');
      const o = (await t.query('select * from group_buy_offers where id = $1 and group_buy_id = $2', [req.body.offerId, req.params.id])).rows[0];
      if (!o) throw notFound('offer');
      const total = Number((await t.query('select coalesce(sum(qty),0)::int n from group_buy_interest where group_buy_id = $1', [req.params.id])).rows[0].n);
      if (total < o.min_qty) {
        await t.query(`update group_buys set status = 'cancelled', published_total = $2, published_total_at = now() where id = $1`, [req.params.id, total]);
        return { status: 'cancelled', reason: 'below_minimum', total, minQty: o.min_qty };
      }
      await t.query(`update group_buys set status = 'offer_chosen', final_offer_id = $2, published_total = $3, published_total_at = now() where id = $1`, [req.params.id, o.id, total]);
      const buyers = (await t.query('select updated_by from group_buy_interest where group_buy_id = $1', [req.params.id])).rows;
      for (const b of buyers) await notify(t, { userId: b.updated_by, event: 'groupbuy.update', title: 'A final group buy offer is ready for your decision', body: `${o.supplier}. Accept or decline it on your own; payment is settled directly with the supplier.`, link: '/portal/governance?tab=groupbuy', dedupeKey: 'gbf:' + req.params.id + ':' + b.updated_by });
      return { status: 'offer_chosen', total };
    });
  });
  app.post('/group-buys/:id/accept', { schema: { tags: ['governance'], params: z.object({ id: uuid }), body: z.object({ businessId: uuid, accept: z.boolean() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const g = (await t.query('select status from group_buys where id = $1', [req.params.id])).rows[0];
      if (!g || g.status !== 'offer_chosen') throw bad('no_final_offer');
      const r = await t.query('update group_buy_interest set accepted_final = $3, updated_at = now() where group_buy_id = $1 and business_id = $2 and app.biz_manage(business_id) returning qty', [req.params.id, req.body.businessId, req.body.accept]);
      if (!r.rowCount) throw forbidden();
      return { ok: true };
    });
  });
  app.post('/group-buys/:id/close', { schema: { tags: ['governance'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'groupbuy.manage');
      await t.query(`update group_buys set status = 'closed' where id = $1`, [req.params.id]);
      return { ok: true };
    });
  });

  // ================================================================ ad manager
  app.get('/ads', { schema: { tags: ['governance'], querystring: z.object({ slot: z.enum(AD_SLOTS).optional() }) } }, async (req) => {
    return app.db.tx(req.ctx(), async t => {
      // Live placements for a slot are public and always labeled Sponsored.
      if (req.query.slot) {
        const rows = (await t.query(`select id, sponsor_name, headline, body, image_media_id, target_url from ad_placements where status = 'approved' and (now() at time zone 'America/Chicago')::date between starts_on and ends_on and slot = $1 order by exclusive desc, random() limit 3`, [req.query.slot])).rows;
        return { label: 'Sponsored', ads: rows.map(r => ({ id: r.id, sponsor: r.sponsor_name, headline: r.headline, body: r.body, imageMediaId: r.image_media_id, clickUrl: `/v1/governance/ads/${r.id}/click` })) };
      }
      req.requireUser();
      const rows = (await t.query(`select a.*, to_char(starts_on,'YYYY-MM-DD') s, to_char(ends_on,'YYYY-MM-DD') e, (select count(*)::int from ad_clicks c where c.ad_id = a.id) clicks from ad_placements a order by a.created_at desc limit 200`)).rows;
      const canReview = await perm(t, 'ads.manage');
      return { note: 'Clicks are counted when someone follows the link. Seen is counted when at least half of a placement is on screen for one second. Each visitor counts once a day.', canReview, ads: rows.map(r => ({ id: r.id, sponsor: r.sponsor_name, businessId: r.business_id, slot: r.slot, headline: r.headline, body: r.body, targetUrl: r.target_url, wordingCheck: wordingCheck(r.headline, r.body),
        startsOn: r.s, endsOn: r.e, exclusive: r.exclusive, status: r.status, reviewNote: r.review_note, clicks: r.clicks })) };
    });
  });
  app.post('/ads', { schema: { tags: ['governance'], body: z.object({ sponsorName: z.string().trim().min(2).max(120), businessId: uuid.optional(), slot: z.enum(AD_SLOTS),
    headline: z.string().trim().min(3).max(90), body: z.string().max(280).optional(), imageMediaId: uuid.optional(), targetUrl: https, startsOn: isoDate, endsOn: isoDate, exclusive: z.boolean().default(false) }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (b.endsOn < b.startsOn) throw bad('bad_dates');
    const out = await app.db.tx(req.ctx(), async t => {
      const mgr = await perm(t, 'ads.manage');
      if (!mgr && !(b.businessId && (await t.query('select app.biz_manage($1) x', [b.businessId])).rows[0].x)) throw forbidden();
      return (await t.query(`insert into ad_placements(sponsor_name, business_id, slot, headline, body, image_media_id, target_url, starts_on, ends_on, exclusive, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
        [b.sponsorName, b.businessId ?? null, b.slot, b.headline, b.body ?? null, b.imageMediaId ?? null, b.targetUrl, b.startsOn, b.endsOn, b.exclusive, a.userId])).rows[0];
    });
    return reply.code(201).send({ ...out, wordingCheck: wordingCheck(b.headline, b.body) });
  });
  app.post('/ads/:id/review', { schema: { tags: ['governance'], params: z.object({ id: uuid }), body: z.object({ decision: z.enum(['approved', 'rejected', 'paused', 'ended']), note: z.string().max(500).optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'ads.manage');
      const ad = (await t.query('select * from ad_placements where id = $1', [req.params.id])).rows[0];
      if (!ad) throw notFound('ad');
      if (b.decision === 'rejected' && !b.note) throw bad('note_required');
      if (b.decision === 'approved' && ad.exclusive) {
        const clash = (await t.query(`select 1 from ad_placements where id <> $1 and slot = $2 and status = 'approved' and daterange(starts_on, ends_on, '[]') && daterange($3::date, $4::date, '[]')`, [ad.id, ad.slot, ad.starts_on, ad.ends_on])).rowCount;
        if (clash) throw bad('slot_taken', 'Another approved placement already runs in this slot for those dates.');
      }
      await t.query('update ad_placements set status = $2, review_note = $3, reviewed_by = $4, reviewed_at = now() where id = $1', [ad.id, b.decision, b.note ?? null, a.userId]);
      await notify(t, { userId: ad.created_by, event: 'ad.update', title: `Your placement "${ad.headline}" is ${b.decision}`, body: b.note, link: '/portal/governance?tab=ads', dedupeKey: 'ad:' + ad.id + ':' + b.decision });
      return { ok: true };
    });
  });
  // Follows the link and counts one click per visitor per day. No personal data is stored.
  app.get('/ads/:id/click', { schema: { tags: ['governance'], params: z.object({ id: uuid }) } }, async (req, reply) => {
    const url = await app.db.tx(req.ctx(), async t => {
      const ad = (await t.query(`select target_url from ad_placements where id = $1 and status = 'approved'`, [req.params.id])).rows[0];
      if (!ad) throw notFound('ad');
      // RR-128: placement days run on Central time, like the rest of the network.
      const day = (await t.query(`select (now() at time zone 'America/Chicago')::date::text d`)).rows[0].d as string;
      const h = createHash('sha256').update(`${req.ip}|${req.headers['user-agent'] ?? ''}|${day}|${req.params.id}`).digest('hex').slice(0, 32);
      await t.query('insert into ad_clicks(ad_id, day, visitor_hash) values ($1,$2,$3) on conflict do nothing', [req.params.id, day, h]);
      // RR-91: a placement that points to the sponsor's own page on THE NET carries the campaign, so a question asked there names it.
      const target = ad.target_url as string;
      let own = false; try { const u = new URL(target); own = u.host === new URL(app.cfg.PUBLIC_WEB_URL).host && /^\/sponsors\/[a-z0-9-]{3,80}$/.test(u.pathname) && !u.search && !u.hash; } catch { own = false; }
      return own ? `${target}?ad=${req.params.id}` : target;
    });
    return reply.redirect(url, 302);
  });

  // RR-127 (S25-0346): placements seen. The website sends the placements that were at least half on screen for one second; each visitor
  // counts once a day per placement (a one-way daily code, never the address). Bots and placements not running today are skipped.
  app.post('/ads/impressions', { schema: { tags: ['governance'], body: z.object({ adIds: z.array(uuid).min(1).max(20) }) } }, async (req, reply) => {
    const ua = String(req.headers['user-agent'] ?? '');
    if (!ua || /bot|crawl|spider|preview|facebookexternalhit|slackbot|twitterbot|linkedinbot|whatsapp|discordbot|embedly|curl|wget|python-requests/i.test(ua)) return reply.code(204).send();
    await app.db.tx(req.ctx(), async t => {
      const day = (await t.query(`select (now() at time zone 'America/Chicago')::date::text d`)).rows[0].d as string;
      const live = (await t.query(`select id from ad_placements where id = any($1::uuid[]) and status = 'approved' and (now() at time zone 'America/Chicago')::date between starts_on and ends_on`, [[...new Set(req.body.adIds)]])).rows;
      for (const a of live) {
        const h = createHash('sha256').update(`${app.cfg.FIELD_ENCRYPTION_KEY}|${day}|${req.ip}|${ua}|${a.id}`).digest('hex').slice(0, 32);
        await t.query('insert into ad_impressions(ad_id, day, visitor_hash) values ($1,$2,$3) on conflict do nothing', [a.id, day, h]);
      }
    });
    return reply.code(204).send();
  });

  // RR-127 (S25-0346): results of a business's placements. Seen and clicks are counted once per visitor per day. Questions are the ones
  // asked through the placement (sponsor page reached from it). Won deals are deals marked won in the business CRM with a person who asked
  // through the placement, won on or after the day they asked.
  app.get('/ads/analytics', { schema: { tags: ['governance'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const biz = req.query.businessId;
      const ok = (await t.query('select app.biz_manage($1) x', [biz])).rows[0].x || await perm(t, 'ads.manage');
      if (!ok) throw forbidden();
      const rows = (await t.query(`select a.id, a.headline, a.slot, a.status, to_char(a.starts_on,'YYYY-MM-DD') s, to_char(a.ends_on,'YYYY-MM-DD') e,
          (select count(*)::int from ad_impressions i where i.ad_id = a.id) seen,
          (select count(*)::int from ad_clicks c where c.ad_id = a.id) clicks,
          (select count(*)::int from page_inquiries q where q.ad_id = a.id and q.business_id = a.business_id) asked,
          (select count(*)::int from crm_opportunities o where o.business_id = a.business_id and o.status = 'won' and exists (select 1 from page_inquiries q
             where q.ad_id = a.id and q.business_id = a.business_id and q.crm_contact_id = o.contact_id and o.won_at >= q.created_at)) won,
          (select coalesce(sum(o.value_cents), 0)::bigint from crm_opportunities o where o.business_id = a.business_id and o.status = 'won' and exists (select 1 from page_inquiries q
             where q.ad_id = a.id and q.business_id = a.business_id and q.crm_contact_id = o.contact_id and o.won_at >= q.created_at)) won_value
        from ad_placements a where a.business_id = $1 order by a.starts_on desc, a.created_at desc limit 100`, [biz])).rows;
      const out = rows.map(r => ({ id: r.id, headline: r.headline, slot: r.slot, status: r.status, startsOn: r.s, endsOn: r.e, impressions: r.seen, clicks: r.clicks,
        clickRatePct: r.seen > 0 ? Math.round((r.clicks / r.seen) * 1000) / 10 : null, inquiries: r.asked, conversions: r.won, conversionValueCents: Number(r.won_value) }));
      const sum = (k: 'impressions' | 'clicks' | 'inquiries' | 'conversions' | 'conversionValueCents') => out.reduce((n, x) => n + x[k], 0);
      return {
        placements: out,
        totals: { impressions: sum('impressions'), clicks: sum('clicks'), inquiries: sum('inquiries'), conversions: sum('conversions'), conversionValueCents: sum('conversionValueCents') },
        definitions: {
          impressions: 'Seen: at least half of the placement was on screen for one second. Each visitor counts once a day. Bots are not counted.',
          clicks: 'Clicks: each visitor who followed the placement link counts once a day.',
          inquiries: 'Questions: questions asked on your sponsor page after arriving from the placement.',
          conversions: 'Won deals: deals marked won in your CRM with a person who asked a question through the placement, won on or after the day they asked.',
        },
      };
    });
  });

  // RR-145 (EIE-0467, 0469, 0475, 0478, 0481, 0482): one Central month of a sponsor's results, counts only. The business's owner or manager
  // reads its own; the office (ads.manage) reads any business, to weigh a renewal on documented results. Months offered: the last twelve.
  app.get('/ads/report', { schema: { tags: ['governance'], querystring: z.object({ businessId: uuid, month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const biz = req.query.businessId;
      const own = (await t.query('select app.biz_manage($1) x', [biz])).rows[0].x as boolean;
      if (!own) await requirePerm(req, t, 'ads.manage');
      const b = (await t.query('select id, display_name from businesses where id = $1 and association_id = app.cur_assoc()', [biz])).rows[0];
      if (!b) throw notFound('business');
      const cur = (await t.query(`select to_char((now() at time zone 'America/Chicago')::date, 'YYYY-MM') m`)).rows[0].m as string;
      const months: string[] = []; { let y = Number(cur.slice(0, 4)), m = Number(cur.slice(5, 7)); for (let i = 0; i < 12; i++) { months.push(`${y}-${String(m).padStart(2, '0')}`); m--; if (!m) { m = 12; y--; } } }
      const month = req.query.month ?? cur;
      if (!months.includes(month)) throw bad('month_out_of_range', 'Pick one of the last twelve months.');
      const from = `${month}-01`;
      const to = (await t.query(`select to_char((date_trunc('month', $1::date) + interval '1 month - 1 day')::date, 'YYYY-MM-DD') d`, [from])).rows[0].d as string;
      // RR-193: the same figures for the month before and for the year to date, plus the program measures, so the sponsor sees the trend.
      const period = async (f: string, e: string) => {
        const r = (await t.query('select app.sponsor_month_report($1, $2::date, $3::date) j', [biz, f, e])).rows[0].j;
        const g = (await t.query('select app.sponsor_program_measures($1, $2::date, $3::date) j', [biz, f, e])).rows[0].j;
        const placements = (r.placements as any[]).map(p => ({ ...p, clickRatePct: p.impressions > 0 ? Math.round((p.clicks / p.impressions) * 1000) / 10 : null, conversionValueCents: Number(p.conversionValueCents) }));
        const sum = (k: string) => placements.reduce((n, x) => n + Number(x[k]), 0);
        return { placements,
          totals: { impressions: sum('impressions'), clicks: sum('clicks'), inquiries: sum('inquiries'), sponsorPageVisits: r.sponsorPageVisits, sponsorPageQuestions: r.sponsorPageQuestions,
            memberPageVisits: r.memberPageVisits, productViews: r.productViews, productInquiries: r.productInquiries, conversions: r.wonDeals, conversionValueCents: Number(r.wonValueCents) },
          program: { offersClaimed: g.offersClaimed, sponsoredEvents: g.sponsoredEvents, eventRegistrations: Number(g.eventRegistrations), eventCheckIns: g.eventCheckIns, introductionsProposed: g.introductionsProposed,
            acceptedIntroductions: g.acceptedIntroductions, memberReporters: g.memberReporters, memberReportedCents: g.memberReportedCents == null ? null : Number(g.memberReportedCents),
            deliverablesDone: g.deliverablesDone, deliverablesTotal: g.deliverablesTotal } };
      };
      const now = await period(from, to);
      const pf = (await t.query(`select to_char($1::date - interval '1 month', 'YYYY-MM-DD') f, to_char($1::date - interval '1 day', 'YYYY-MM-DD') e`, [from])).rows[0];
      const prior = await period(pf.f, pf.e);
      const yf = `${month.slice(0, 4)}-01-01`;
      const ytd = await period(yf, to);
      return {
        business: { id: b.id, name: b.display_name }, month, from, to, months, partial: month === cur,
        totals: now.totals, program: now.program,
        priorMonth: { month: pf.f.slice(0, 7), totals: prior.totals, program: prior.program },
        yearToDate: { from: yf, to, totals: ytd.totals, program: ytd.program },
        placements: now.placements,
        definitions: {
          impressions: 'Seen: at least half of a placement was on screen for one second. Each visitor counts once a day. Bots are not counted.',
          clicks: 'Clicks: each visitor who followed a placement link counts once a day.',
          inquiries: 'Questions from placements: questions asked on your sponsor page after arriving from a placement.',
          sponsorPageVisits: 'Sponsor page visits: visitors to your sponsor profile page, once a day each. Your own people are not counted.',
          productInquiries: 'Product inquiries: questions guests sent from your product and service pages.',
          conversions: 'Won deals: deals won this month in your CRM with a person who asked through a placement first. Each deal counts once, for the placement they first asked through.',
          offersClaimed: 'Offers claimed: member offers from your business that members claimed.',
          eventReach: 'Event reach: confirmed sign-ups and check-ins at THE NET events that named you as a sponsor.',
          introductions: 'Introductions: introductions the office proposed for you, and the ones members accepted. Members choose whether to take sponsor introductions.',
          memberReported: 'Business members reported doing with you: shown only once three or more member businesses have reported, as they reported it. Information only.',
          deliverables: 'Package delivery: deliverables in your agreements for these dates that the office has recorded as done.',
          dates: 'Months run on Central time. Only counts are shown, never names or email addresses.',
        },
      };
    });
  });

  // ================================================================ association revenue ledger and statements
  app.get('/ledger/basis', { schema: { tags: ['governance'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'finance.read');
      const b = (await t.query('select * from association_fee_basis where association_id = app.cur_assoc()')).rows[0];
      return { basis: b ? { ratePct: Number(b.rate_pct), tiers: b.tiers, eligible: b.eligible, acceptedAt: b.accepted_at, setAt: b.set_at } : null, categories: LEDGER_CATS };
    });
  });
  app.put('/ledger/basis', { schema: { tags: ['governance'], body: z.object({ ratePct: z.number().min(0).max(100).default(0), tiers: z.array(z.object({ upToCents: z.number().int().positive().nullable(), ratePct: z.number().min(0).max(100) })).max(10).default([]),
    eligible: z.array(z.enum(LEDGER_CATS)).min(1), reason: z.string().trim().min(5).max(1000) }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    if (b.tiers.length && b.tiers.slice(0, -1).some(x => x.upToCents === null)) throw bad('bad_tiers', 'Only the last tier can be open ended.');
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'platform.billing.manage');
      const prev = (await t.query('select rate_pct, tiers, eligible from association_fee_basis where association_id = app.cur_assoc()')).rows[0] ?? null;
      await t.query(`insert into association_fee_basis(association_id, rate_pct, tiers, eligible, set_by) values (app.cur_assoc(),$1,$2,$3,$4)
        on conflict (association_id) do update set rate_pct = excluded.rate_pct, tiers = excluded.tiers, eligible = excluded.eligible, set_by = excluded.set_by, set_at = now(), accepted_at = null, accepted_by = null`,
        [b.ratePct, JSON.stringify(b.tiers), b.eligible, a.userId]);
      await t.query('insert into association_fee_term_changes(association_id, changed_by, reason, previous, next) values (app.cur_assoc(),$1,$2,$3,$4)', [a.userId, b.reason, JSON.stringify(prev ?? {}), JSON.stringify({ ratePct: b.ratePct, tiers: b.tiers, eligible: b.eligible })]);
      return { ok: true, note: 'New terms are on hold until the association owner accepts them.' };
    });
  });
  app.post('/ledger/basis/accept', { schema: { tags: ['governance'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const owner = (await t.query('select owner_user_id from associations where id = app.cur_assoc()')).rows[0]?.owner_user_id;
      if (owner !== a.userId) throw forbidden('owner_only', 'Only the association owner can accept fee terms.');
      const r = await t.query('select app.has_perm($1) x', ['finance.read']);
      if (!r.rows[0].x) throw forbidden();
      await t.query('update association_fee_basis set accepted_at = now(), accepted_by = $1 where association_id = app.cur_assoc() and accepted_at is null', [a.userId]);
      return { ok: true };
    });
  });
  app.post('/ledger', { schema: { tags: ['governance'], body: z.object({ entryDate: isoDate, kind: z.enum(['receipt', 'refund', 'dispute_lost', 'dispute_won']), category: z.enum(LEDGER_CATS),
    amountCents: z.number().int().positive(), originalDate: isoDate.optional(), processorRef: z.string().max(120).optional(), note: z.string().max(500).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (b.kind !== 'receipt' && !b.originalDate) throw bad('original_date_required', 'Give the date of the original receipt.');
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'finance.record');
      return (await t.query('insert into association_ledger(entry_date, kind, category, amount_cents, original_date, processor_ref, note, recorded_by) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id',
        [b.entryDate, b.kind, b.category, b.amountCents, b.originalDate ?? null, b.processorRef ?? null, b.note ?? null, a.userId])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.get('/ledger/statement', { schema: { tags: ['governance'], querystring: z.object({ month: z.string().regex(/^\d{4}-\d{2}$/).default(ym()) }) } }, async (req) => {
    req.requireUser(); const m = req.query.month;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'finance.read');
      const basis = (await t.query('select * from association_fee_basis where association_id = app.cur_assoc()')).rows[0] ?? { rate_pct: 0, tiers: [], eligible: ['dues', 'joining'], accepted_at: null };
      const fb = (await t.query(`select to_char(first_billable_date,'YYYY-MM-DD') d from associations where id = app.cur_assoc()`)).rows[0]?.d as string | null;
      const all = (await t.query(`select to_char(entry_date,'YYYY-MM-DD') d, to_char(original_date,'YYYY-MM-DD') od, kind, category, amount_cents::bigint a, processor_ref, note from association_ledger order by entry_date, created_at`)).rows
        .map(r => ({ ...r, a: Number(r.a) }));
      const calc = (month: string): any => {
        const L = all.filter(e => e.d.slice(0, 7) === month); const elig = (e: any) => basis.eligible.includes(e.category);
        const beforeWaiverEnd = (d: string | null) => !!(fb && d && d < fb);
        const sum = (f: (e: any) => boolean) => L.filter(f).reduce((s, e) => s + e.a, 0);
        const gross = sum(e => e.kind === 'receipt' && elig(e) && !beforeWaiverEnd(e.d));
        const waived = sum(e => e.kind === 'receipt' && elig(e) && beforeWaiverEnd(e.d));
        const refunds = sum(e => e.kind === 'refund' && elig(e) && !beforeWaiverEnd(e.od));
        const lost = sum(e => e.kind === 'dispute_lost' && elig(e) && !beforeWaiverEnd(e.od));
        const restored = sum(e => e.kind === 'dispute_won' && elig(e) && !beforeWaiverEnd(e.od));
        const excluded = sum(e => e.kind === 'receipt' && !elig(e));
        const [y, mo] = month.split('-').map(Number);
        const prevM = new Date(Date.UTC(y!, mo! - 2, 1)).toISOString().slice(0, 7);
        const carry = all.some(e => e.d < prevM + '-01' || e.d.slice(0, 7) === prevM) ? Math.min(0, calc(prevM).net) : 0;
        const base = gross - refunds - lost + restored; const net = base + carry;
        const allWaived = !!fb && month + '-31' < fb;
        const fee = allWaived || !basis.accepted_at ? 0 : feeFor(net, basis);
        return { gross, waived, refunds, lost, restored, excluded, base, carry, net, fee, allWaived, entries: L };
      };
      const c = calc(m);
      return { month: m, firstBillableDate: fb, termsAccepted: !!basis.accepted_at, ...c,
        note: c.allWaived ? 'This month is inside the founding waiver. The statement shows zero due and no collection is attempted.' : !basis.accepted_at ? 'Fee terms are not accepted. Billing is on hold.' : null };
    });
  });
};
