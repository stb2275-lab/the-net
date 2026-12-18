import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { bad, notFound, forbidden } from '../../lib/errors.js';
import { requireActiveMember, requirePerm } from '../../lib/guard.js';
import { notify } from '../../lib/notify.js';
import type { Tx } from '../../db.js';
import { approvalStep, clearApprovals } from '../../lib/approvals.js';

// Classroom, points, levels and mentorship.
const uuid = z.string().uuid();
const https = z.string().regex(/^https:\/\//).max(500);
// Platform order and the hosts each platform owns (C21-0157). A link on any other host is not shown.
const SOCIAL: [string, string, RegExp][] = [
  ['facebook', 'Facebook', /^(www\.|m\.|business\.)?(facebook\.com|fb\.com)$/], ['instagram', 'Instagram', /^(www\.)?instagram\.com$/],
  ['linkedin', 'LinkedIn', /^([a-z]{2,3}\.)?(www\.)?linkedin\.com$/], ['tiktok', 'TikTok', /^(www\.|m\.)?tiktok\.com$/],
  ['youtube', 'YouTube', /^((www|m)\.)?youtube\.com$|^youtu\.be$/], ['x', 'X', /^(www\.|mobile\.)?(x\.com|twitter\.com)$/],
  ['threads', 'Threads', /^(www\.)?threads\.(net|com)$/], ['pinterest', 'Pinterest', /^([a-z]{2}\.)?(www\.)?pinterest\.com$/],
  ['snapchat', 'Snapchat', /^(www\.)?snapchat\.com$/], ['whatsapp', 'WhatsApp', /^wa\.me$|^(www\.|api\.)?whatsapp\.com$/],
  ['google', 'Google Business Profile', /^business\.google\.com$|^g\.page$|^maps\.app\.goo\.gl$|^(www\.)?google\.com$/],
];
function socialLinks(urls: string[], website: string | null) {
  const out: { platform: string; label: string; url: string }[] = [];
  for (const [key, label, host] of SOCIAL) for (const u of urls) {
    let x: URL; try { x = new URL(u); } catch { continue; }
    if (x.protocol !== 'https:' || !host.test(x.hostname.toLowerCase())) continue;
    if (key === 'google' && /google\.com$/.test(x.hostname) && x.hostname !== 'business.google.com' && !x.pathname.startsWith('/maps')) continue;
    if (!out.some(o => o.url === u)) out.push({ platform: key, label, url: u });
  }
  if (website) { try { if (new URL(website).protocol === 'https:') out.push({ platform: 'website', label: 'Website', url: website }); } catch { /* not a link */ } }
  return out;
}

export const CATEGORIES = ['starting', 'funding', 'credit', 'govcon', 'grants', 'sales_marketing', 'ai', 'social', 'real_estate', 'construction', 'leadership', 'compliance', 'accounting', 'operations'] as const;
const PASS = 70;

/** Awards points through the database rule (cap, one award per record). Returns the points given. */
export async function award(t: Tx, userId: string | null | undefined, key: string, sourceId: string) {
  if (!userId) return 0;
  return Number((await t.query('select app.award_points($1,$2,$3) as p', [userId, key, sourceId])).rows[0]?.p ?? 0);
}
export async function standing(t: Tx, userId: string) {
  const total = Number((await t.query('select coalesce(sum(points),0)::int p from point_ledger where user_id = $1', [userId])).rows[0].p);
  const lv = (await t.query('select level, name, min_points from level_thresholds where association_id = app.cur_assoc() order by level')).rows;
  const cur = [...lv].reverse().find(l => total >= l.min_points) ?? lv[0];
  const next = lv.find(l => l.level === (cur?.level ?? 0) + 1) ?? null;
  return { points: total, level: cur?.level ?? 1, levelName: cur?.name ?? 'New Member', next: next ? { level: next.level, name: next.name, pointsNeeded: next.min_points - total } : null };
}

export const classroomRoutes: FastifyPluginAsyncZod = async (app) => {
  // ---------------------------------------------------------------- courses
  app.get('/courses', { schema: { tags: ['classroom'], querystring: z.object({ category: z.enum(CATEGORIES).optional(), mine: z.coerce.boolean().default(false), pending: z.coerce.boolean().default(false) }) } }, async (req) => {
    const q = req.query; const uid = req.auth?.userId ?? null;
    return app.db.tx(req.ctx(), async t => {
      if (q.pending) await requirePerm(req, t, 'courses.approve');
      const rows = (await t.query(`select c.*, p.display_name instructor,
          (select count(*)::int from course_lessons l join course_modules m on m.id = l.module_id where m.course_id = c.id) lessons,
          (select count(*)::int from lesson_progress lp join course_lessons l on l.id = lp.lesson_id join course_modules m on m.id = l.module_id where m.course_id = c.id and lp.user_id = $2) done
        from courses c join public_people p on p.id = c.instructor_user_id
        where ($1::text is null or c.category = $1) and (case when $3 then c.instructor_user_id = $2 when $4 then c.status = 'pending' else c.status = 'published' end)
        order by c.created_at desc limit 200`, [q.category ?? null, uid, q.mine, q.pending])).rows;
      return { courses: rows.map(c => ({ id: c.id, title: c.title, summary: c.summary, category: c.category, instructor: c.instructor, access: c.access, minLevel: c.min_level, status: c.status, lessons: c.lessons, completedLessons: c.done })) };
    });
  });
  app.post('/courses', { schema: { tags: ['classroom'], body: z.object({ title: z.string().trim().min(3).max(160), summary: z.string().trim().min(10).max(2000), category: z.enum(CATEGORIES),
    access: z.enum(['free', 'member', 'premium']).default('member'), minLevel: z.number().int().min(1).max(9).default(1) }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      const ok = (await t.query(`select app.active_member() or app.has_perm('courses.manage') x`)).rows[0].x;
      if (!ok) throw forbidden('membership_required');
      return (await t.query('insert into courses(title, summary, category, instructor_user_id, access, min_level) values ($1,$2,$3,$4,$5,$6) returning id', [b.title, b.summary, b.category, a.userId, b.access, b.minLevel])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.post('/courses/:id/modules', { schema: { tags: ['classroom'], params: z.object({ id: uuid }), body: z.object({ title: z.string().trim().min(2).max(160), position: z.number().int().default(0) }) } }, async (req, reply) => {
    req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      if (!(await t.query('select app.course_editor($1) x', [req.params.id])).rows[0].x) throw forbidden();
      return (await t.query('insert into course_modules(course_id, title, position) values ($1,$2,$3) returning id', [req.params.id, req.body.title, req.body.position])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.post('/modules/:id/lessons', { schema: { tags: ['classroom'], params: z.object({ id: uuid }), body: z.object({ title: z.string().trim().min(2).max(160), kind: z.enum(['text', 'video', 'document', 'audio', 'quiz']),
    body: z.string().max(20000).optional(), mediaUrl: https.optional(), position: z.number().int().default(0), releaseAt: z.string().datetime({ offset: true }).optional(),
    questions: z.array(z.object({ prompt: z.string().min(3).max(500), options: z.array(z.string().min(1).max(200)).min(2).max(6), correctIndex: z.number().int().min(0) })).max(30).default([]) }) } }, async (req, reply) => {
    req.requireUser(); const b = req.body;
    if (b.kind === 'quiz' && !b.questions.length) throw bad('questions_required');
    if (b.questions.some(q => q.correctIndex >= q.options.length)) throw bad('bad_answer_index');
    if (['video', 'document', 'audio'].includes(b.kind) && !b.mediaUrl) throw bad('media_required', 'Add the link to the video, document or audio.');
    const out = await app.db.tx(req.ctx(), async t => {
      const m = (await t.query('select course_id from course_modules where id = $1', [req.params.id])).rows[0];
      if (!m || !(await t.query('select app.course_editor($1) x', [m.course_id])).rows[0].x) throw forbidden();
      const l = (await t.query('insert into course_lessons(module_id, title, kind, body, media_url, position, release_at) values ($1,$2,$3,$4,$5,$6,$7) returning id',
        [req.params.id, b.title, b.kind, b.body ?? null, b.mediaUrl ?? null, b.position, b.releaseAt ?? null])).rows[0];
      for (const [i, q] of b.questions.entries()) await t.query('insert into quiz_questions(lesson_id, prompt, options, correct_index, position) values ($1,$2,$3,$4,$5)', [l.id, q.prompt, q.options, q.correctIndex, i]);
      return l;
    });
    return reply.code(201).send(out);
  });
  app.post('/courses/:id/status', { schema: { tags: ['classroom'], params: z.object({ id: uuid }), body: z.object({ status: z.enum(['pending', 'published', 'archived', 'draft']) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const c = (await t.query('select * from courses where id = $1', [req.params.id])).rows[0];
      if (!c) throw notFound('course');
      if (req.body.status === 'published') {
        await requirePerm(req, t, 'courses.approve');
        const n = (await t.query('select count(*)::int n from course_lessons l join course_modules m on m.id = l.module_id where m.course_id = $1', [c.id])).rows[0].n;
        if (!n) throw bad('no_lessons', 'Add at least one lesson before publishing.');
        // RR-119: a second administrator's approval when the office requires two.
        const step = await approvalStep(t, 'course', c.id, a.userId);
        if (!step.done) return { ok: true, status: 'awaiting_second_approval', approvals: step.have, needed: step.need };
        await t.query(`update courses set status = 'published', approved_by = $2, approved_at = now() where id = $1`, [c.id, a.userId]);
        await notify(t, { userId: c.instructor_user_id, event: 'classroom.update', title: `Your course "${c.title}" is published`, link: `/portal/classroom?id=${c.id}`, dedupeKey: 'cpub:' + c.id });
      } else {
        if (c.instructor_user_id !== a.userId) await requirePerm(req, t, 'courses.manage');
        await t.query('update courses set status = $2 where id = $1', [c.id, req.body.status]);
        await clearApprovals(t, 'course', c.id);
      }
      return { ok: true };
    });
  });
  app.get('/courses/:id', { schema: { tags: ['classroom'], params: z.object({ id: uuid }) } }, async (req) => {
    const uid = req.auth?.userId ?? null;
    return app.db.tx(req.ctx(), async t => {
      const c = (await t.query('select c.*, p.display_name instructor, app.course_editor(c.id) editor from courses c join public_people p on p.id = c.instructor_user_id where c.id = $1', [req.params.id])).rows[0];
      if (!c) throw notFound('course');
      const me = uid ? await standing(t, uid) : null;
      const locked = !c.editor && (me?.level ?? 1) < c.min_level;
      const mods = (await t.query('select * from course_modules where course_id = $1 order by position, title', [c.id])).rows;
      const lessons = (await t.query(`select l.*, lp.completed_at, lp.quiz_score from course_lessons l join course_modules m on m.id = l.module_id left join lesson_progress lp on lp.lesson_id = l.id and lp.user_id = $2
        where m.course_id = $1 order by l.position, l.title`, [c.id, uid])).rows;
      const qs = (await t.query('select q.* from quiz_questions q join course_lessons l on l.id = q.lesson_id join course_modules m on m.id = l.module_id where m.course_id = $1 order by q.position', [c.id])).rows;
      const cert = uid ? (await t.query('select certificate_no, issued_at from certificates where course_id = $1 and user_id = $2', [c.id, uid])).rows[0] : null;
      const now = Date.now();
      return { course: { id: c.id, title: c.title, summary: c.summary, category: c.category, instructor: c.instructor, access: c.access, minLevel: c.min_level, status: c.status, editor: c.editor, locked },
        modules: mods.map(m => ({ id: m.id, title: m.title, lessons: lessons.filter(l => l.module_id === m.id).map(l => {
          const open = !locked && (!l.release_at || new Date(l.release_at).getTime() <= now || c.editor);
          return { id: l.id, title: l.title, kind: l.kind, completed: !!l.completed_at, quizScore: l.quiz_score, releaseAt: l.release_at, open,
            body: open ? l.body : null, mediaUrl: open ? l.media_url : null,
            // Answers never leave the server; only the questions and options do.
            questions: open ? qs.filter(q => q.lesson_id === l.id).map(q => ({ id: q.id, prompt: q.prompt, options: q.options })) : [] };
        }) })),
        certificate: cert ? { number: cert.certificate_no, issuedAt: cert.issued_at } : null, me };
    });
  });
  app.post('/lessons/:id/complete', { schema: { tags: ['classroom'], params: z.object({ id: uuid }), body: z.object({ answers: z.record(z.string(), z.number().int().min(0)).default({}) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const l = (await t.query('select l.*, m.course_id from course_lessons l join course_modules m on m.id = l.module_id where l.id = $1', [req.params.id])).rows[0];
      if (!l) throw notFound('lesson');
      const c = (await t.query('select * from courses where id = $1', [l.course_id])).rows[0];
      if (c.status !== 'published') throw bad('not_published');
      if ((await standing(t, a.userId)).level < c.min_level) throw forbidden('level_locked', `This course opens at level ${c.min_level}.`);
      if (l.release_at && new Date(l.release_at).getTime() > Date.now()) throw bad('not_released');
      let score: number | null = null;
      if (l.kind === 'quiz') {
        const qs = (await t.query('select id, correct_index from quiz_questions where lesson_id = $1', [l.id])).rows;
        const right = qs.filter(q => req.body.answers[q.id] === q.correct_index).length;
        score = Math.round((right / qs.length) * 100);
        if (score < PASS) return { completed: false, score, pass: PASS };
      }
      const ins = await t.query(`insert into lesson_progress(user_id, lesson_id, quiz_score) values ($1,$2,$3) on conflict (user_id, lesson_id) do update set quiz_score = greatest(lesson_progress.quiz_score, excluded.quiz_score) returning (xmax = 0) as fresh`, [a.userId, l.id, score]);
      let points = 0;
      if (ins.rows[0].fresh) points += await award(t, a.userId, 'lesson_completed', l.id);
      const left = (await t.query(`select count(*)::int n from course_lessons x join course_modules m on m.id = x.module_id where m.course_id = $1
        and not exists (select 1 from lesson_progress p where p.lesson_id = x.id and p.user_id = $2)`, [c.id, a.userId])).rows[0].n;
      let certificate: string | null = null;
      if (left === 0) {
        const r = (await t.query('insert into certificates(course_id, user_id) values ($1,$2) on conflict do nothing returning certificate_no', [c.id, a.userId])).rows[0];
        if (r) { certificate = r.certificate_no; points += await award(t, a.userId, 'course_completed', c.id); }
      }
      return { completed: true, score, points, certificate };
    });
  });
  // Anyone can check a certificate number. It shows completion of a THE NET course, not an accreditation or license.
  app.get('/certificates/:no', { schema: { tags: ['classroom'], params: z.object({ no: z.string().regex(/^NET-C-\d{4}-\d{6}$/) }) } }, async (req) => app.db.tx(req.ctx(), async t => {
    const r = (await t.query('select * from app.certificate_lookup($1)', [req.params.no])).rows[0];
    if (!r) throw notFound('certificate');
    return { certificate: { number: r.certificate_no, course: r.title, holder: r.holder, issuedAt: r.issued_at, statement: 'Certificate of completion of a THE NET Classroom course. It is not an accreditation, license or professional credential.' } };
  }));

  // ---------------------------------------------------------------- points and levels
  app.get('/points/me', { schema: { tags: ['classroom'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const s = await standing(t, a.userId);
      const recent = (await t.query('select event_key, points, reason, created_at from point_ledger where user_id = $1 order by id desc limit 30', [a.userId])).rows;
      return { ...s, recent: recent.map(r => ({ event: r.event_key, points: r.points, reason: r.reason, at: r.created_at })) };
    });
  });
  app.get('/levels', { schema: { tags: ['classroom'] } }, async (req) => app.db.tx(req.ctx(), async t => {
    const lv = (await t.query('select level, name, min_points from level_thresholds where association_id = app.cur_assoc() order by level')).rows;
    const rules = (await t.query('select event_key, points, daily_cap from point_rules where association_id = app.cur_assoc() order by event_key')).rows;
    return { levels: lv.map(l => ({ level: l.level, name: l.name, minPoints: l.min_points })), rules: rules.map(r => ({ event: r.event_key, points: r.points, dailyCap: r.daily_cap })) };
  }));
  // Members tab, member map and people pickers. Active members only; nothing private is returned.
  app.get('/members', { schema: { tags: ['community'], querystring: z.object({ q: z.string().max(80).optional() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const ok = (await t.query(`select app.active_member() or app.has_perm('members.read') or app.has_perm('board.manage') or app.has_perm('awards.manage') or app.has_perm('committees.manage') x`)).rows[0].x;
      if (!ok) throw forbidden('membership_required', 'The member list is open to active members.');
      const q = req.query.q ? `%${req.query.q.toLowerCase()}%` : null;
      const rows = (await t.query(`select * from app.member_people() where $1::text is null or lower(display_name || ' ' || business_name || ' ' || coalesce(city,'') || ' ' || coalesce(industry,'')) like $1`, [q])).rows;
      const cities = new Map<string, number>();
      for (const r of rows) { const k = [r.city, r.region].filter(Boolean).join(', ') || 'Location not listed'; cities.set(k, (cities.get(k) ?? 0) + 1); }
      return { members: rows.map(r => ({ userId: r.user_id, name: r.display_name, headline: r.headline, businessId: r.business_id, business: r.business_name, slug: r.business_slug, city: r.city, region: r.region, industry: r.industry })),
        byCity: [...cities.entries()].map(([place, count]) => ({ place, count })).sort((a, b) => b.count - a.count) };
    });
  });
  // RR-136 (C21-0157; matching member app R-136): Social profiles view of the directory. Member businesses in good standing that chose to
  // list social accounts, with each link kept only when it is on that platform's own host, in a fixed platform order. Search, industry and
  // platform filters; platform counts follow the search and industry filters.
  app.get('/members/social', { schema: { tags: ['community'], querystring: z.object({ q: z.string().max(80).optional(), industry: z.string().max(120).optional(),
    platform: z.enum(SOCIAL.map(x => x[0]) as [string, ...string[]]).optional() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const ok = (await t.query(`select app.active_member() or app.has_perm('members.read') or app.has_perm('board.manage') or app.has_perm('awards.manage') or app.has_perm('committees.manage') x`)).rows[0].x;
      if (!ok) throw forbidden('membership_required', 'The member list is open to active members.');
      const q = req.query.q?.trim().toLowerCase() || null;
      const all = (await t.query('select * from app.member_social_profiles()')).rows.map(r => ({ businessId: r.business_id as string, business: r.business_name as string, slug: r.business_slug as string,
        person: r.person as string | null, city: r.city as string | null, region: r.region as string | null, industry: r.industry as string | null,
        links: socialLinks(r.social_links ?? [], r.website) })).filter(r => r.links.some(l => l.platform !== 'website'));
      const industries = [...new Set(all.map(r => r.industry).filter(Boolean) as string[])].sort();
      const matched = all.filter(r => (!q || [r.business, r.person, r.city, r.region, r.industry].filter(Boolean).join(' ').toLowerCase().includes(q)) && (!req.query.industry || r.industry === req.query.industry));
      const platforms = SOCIAL.map(([key, label]) => ({ key, label, count: matched.filter(r => r.links.some(l => l.platform === key)).length })).filter(p => p.count > 0);
      const rows = req.query.platform ? matched.filter(r => r.links.some(l => l.platform === req.query.platform)) : matched;
      return { profiles: rows, platforms, industries, total: matched.length };
    });
  });
  // Steven, 16 December 2026: "we dont need a leader board like Skool take that out". No ranking of members by points is offered.
  app.put('/levels/:level', { schema: { tags: ['classroom'], params: z.object({ level: z.coerce.number().int().min(1).max(9) }), body: z.object({ name: z.string().min(2).max(60), minPoints: z.number().int().min(0) }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'communities.manage');
      const lv = (await t.query('select level, min_points from level_thresholds where association_id = app.cur_assoc() order by level')).rows;
      const next = lv.map(l => l.level === req.params.level ? req.body.minPoints : l.min_points);
      if (next.some((v, i) => i > 0 && v <= next[i - 1]!) || next[0] !== 0) throw bad('thresholds_order', 'Level 1 starts at 0 and each level needs more points than the one before.');
      await t.query('update level_thresholds set name = $2, min_points = $3 where association_id = app.cur_assoc() and level = $1', [req.params.level, req.body.name, req.body.minPoints]);
      return { ok: true };
    });
  });
  app.put('/point-rules/:key', { schema: { tags: ['classroom'], params: z.object({ key: z.string().max(40) }), body: z.object({ points: z.number().int().min(0).max(500), dailyCap: z.number().int().min(0).max(10000) }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'communities.manage');
      const r = await t.query('update point_rules set points = $2, daily_cap = $3 where association_id = app.cur_assoc() and event_key = $1', [req.params.key, req.body.points, req.body.dailyCap]);
      if (!r.rowCount) throw notFound('rule');
      return { ok: true };
    });
  });
  app.post('/points/adjust', { schema: { tags: ['classroom'], body: z.object({ userId: uuid, points: z.number().int().min(-1000).max(1000).refine(x => x !== 0), reason: z.string().trim().min(5).max(500) }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'communities.manage');
      await t.query(`insert into point_ledger(user_id, event_key, points, source_id, reason, awarded_by) values ($1,'adjustment',$2,$3,$4,$5)`, [req.body.userId, req.body.points, 'adj:' + Date.now(), req.body.reason, a.userId]);
      return { ok: true };
    });
    return reply.code(201).send(out);
  });

  // ---------------------------------------------------------------- mentorship
  const enc = (id: string, uid: string, s: string) => app.crypto.encrypt(s, 'mnote:' + id + ':' + uid);
  const dec = (id: string, uid: string, s: string) => { try { return app.crypto.decrypt(s, 'mnote:' + id + ':' + uid); } catch { return null; } };
  app.put('/mentor-profile', { schema: { tags: ['mentorship'], body: z.object({ topics: z.string().trim().min(5).max(1000), capacity: z.number().int().min(1).max(10).default(2), accepting: z.boolean().default(true) }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      await t.query(`insert into mentor_profiles(user_id, topics, capacity, accepting) values ($1,$2,$3,$4) on conflict (user_id) do update set topics = $2, capacity = $3, accepting = $4`, [a.userId, b.topics, b.capacity, b.accepting]);
      return { ok: true };
    });
  });
  app.get('/mentors', { schema: { tags: ['mentorship'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      const r = (await t.query(`select m.user_id, m.topics, m.capacity, p.display_name, p.headline, app.mentor_load(m.user_id) active
        from mentor_profiles m join public_people p on p.id = m.user_id where m.accepting order by p.display_name`)).rows;
      return { mentors: r.map(x => ({ userId: x.user_id, name: x.display_name, headline: x.headline, topics: x.topics, openSlots: Math.max(0, x.capacity - x.active) })) };
    });
  });
  app.post('/mentorships', { schema: { tags: ['mentorship'], body: z.object({ mentorUserId: uuid, goals: z.string().trim().min(5).max(2000) }) } }, async (req, reply) => {
    const a = req.requireUser();
    if (req.body.mentorUserId === a.userId) throw bad('self');
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      const m = (await t.query(`select m.capacity, app.mentor_load(m.user_id) active from mentor_profiles m where m.user_id = $1 and m.accepting`, [req.body.mentorUserId])).rows[0];
      if (!m) throw notFound('mentor');
      if (m.active >= m.capacity) throw bad('mentor_full', 'This mentor has no open places right now.');
      if ((await t.query(`select 1 from mentorships where mentor_user_id = $1 and mentee_user_id = $2 and status in ('requested','active')`, [req.body.mentorUserId, a.userId])).rowCount) throw bad('already_requested');
      const r = (await t.query('insert into mentorships(mentor_user_id, mentee_user_id, goals) values ($1,$2,$3) returning id', [req.body.mentorUserId, a.userId, req.body.goals])).rows[0];
      await notify(t, { userId: req.body.mentorUserId, event: 'mentorship.request', title: 'A member asked you to mentor them', link: '/portal/classroom?tab=mentors', dedupeKey: 'ms:' + r.id });
      return r;
    });
    return reply.code(201).send(out);
  });
  app.get('/mentorships', { schema: { tags: ['mentorship'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query(`select m.*, mp.display_name mentor, ep.display_name mentee, n.body_enc from mentorships m join public_people mp on mp.id = m.mentor_user_id join public_people ep on ep.id = m.mentee_user_id
        left join mentor_notes n on n.mentorship_id = m.id and n.user_id = $1 where m.mentor_user_id = $1 or m.mentee_user_id = $1 order by m.created_at desc`, [a.userId])).rows;
      return { mentorships: r.map(x => ({ id: x.id, role: x.mentor_user_id === a.userId ? 'mentor' : 'mentee', mentor: x.mentor, mentee: x.mentee, goals: x.goals, status: x.status, milestones: x.milestones,
        myNotes: x.body_enc ? dec(x.id, a.userId, x.body_enc) : null, createdAt: x.created_at })) };
    });
  });
  app.post('/mentorships/:id', { schema: { tags: ['mentorship'], params: z.object({ id: uuid }), body: z.object({ action: z.enum(['accept', 'decline', 'end', 'add_milestone', 'complete_milestone', 'notes']),
    title: z.string().max(200).optional(), index: z.number().int().min(0).optional(), notes: z.string().max(8000).optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      const m = (await t.query('select * from mentorships where id = $1 for update', [req.params.id])).rows[0];
      if (!m) throw notFound('mentorship');
      const isMentor = m.mentor_user_id === a.userId;
      if (b.action === 'notes') {
        // Each side's notes are private to that person and stored encrypted.
        await t.query(`insert into mentor_notes(mentorship_id, user_id, body_enc) values ($1,$2,$3) on conflict (mentorship_id, user_id) do update set body_enc = $3, updated_at = now()`, [m.id, a.userId, enc(m.id, a.userId, b.notes ?? '')]);
        return { ok: true };
      }
      if (b.action === 'accept' || b.action === 'decline') {
        if (!isMentor) throw forbidden('mentor_only');
        if (m.status !== 'requested') throw bad('not_pending');
        await t.query('update mentorships set status = $2 where id = $1', [m.id, b.action === 'accept' ? 'active' : 'declined']);
      } else if (b.action === 'end') await t.query(`update mentorships set status = 'ended' where id = $1`, [m.id]);
      else {
        if (m.status !== 'active') throw bad('not_active');
        const ms = (m.milestones as { title: string; done: boolean }[]) ?? [];
        if (b.action === 'add_milestone') { if (!b.title) throw bad('title_required'); ms.push({ title: b.title, done: false }); }
        else { if (b.index == null || !ms[b.index]) throw bad('no_milestone'); ms[b.index]!.done = true; }
        await t.query('update mentorships set milestones = $2 where id = $1', [m.id, JSON.stringify(ms)]);
      }
      return { ok: true };
    });
  });
};
