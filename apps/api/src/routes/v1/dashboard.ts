import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireBizRole } from '../../lib/guard.js';

// Personalized daily business dashboard for the member home page (Community Platform Specification A-05) and the weekly business development report.
// Every figure is a count or list of the member's own records; nothing is estimated. Each query runs under the member's row level security.
const ANY_ROLE = ['owner', 'manager', 'sales_rep', 'assistant'];
const OPEN_REFERRAL = ['completed', 'declined', 'lost', 'withdrawn'];

export const dashboardRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/', { schema: { tags: ['dashboard'], querystring: z.object({ businessId: z.string().uuid() }) } }, async (req) => {
    const a = req.requireUser(); const biz = req.query.businessId;
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, biz, ANY_ROLE);
      const q = async (sql: string, p: unknown[] = []) => (await t.query(sql, p)).rows;
      const member = !!(await q('select app.active_member() ok'))[0]?.ok;
      const me = (await q('select city, primary_industry_id from businesses where id = $1', [biz]))[0];

      const matches = member ? (await q(`select b.id, b.display_name, b.slug, b.city, i.name_en industry, (b.primary_industry_id = $2) same_industry, (lower(b.city) = lower($3)) same_city, b.created_at
          from businesses b left join industries i on i.id = b.primary_industry_id
          where b.id <> $1 and app.biz_listed(b.id) and (b.primary_industry_id = $2 or lower(b.city) = lower($3))
          and not exists (select 1 from intro_requests r where r.business_id = $1 and r.target_business_id = b.id)
          order by b.created_at desc limit 5`, [biz, me?.primary_industry_id ?? null, me?.city ?? '']))
        .map(r => ({ businessId: r.id, name: r.display_name, slug: r.slug, city: r.city, industry: r.industry, joinedAt: r.created_at,
          why: r.same_industry && r.same_city ? 'Same industry and same city' : r.same_industry ? 'Same industry, possible collaborator' : 'Same city, possible referral partner' })) : [];

      const unread = Number((await q(`select coalesce(sum((select count(*) from messages x where x.conversation_id = cm.conversation_id and x.created_at > coalesce(cm.last_read_at, 'epoch')
          and x.sender_id <> $1 and x.deleted_at is null)), 0) n, count(*) filter (where exists (select 1 from messages x where x.conversation_id = cm.conversation_id and x.created_at > coalesce(cm.last_read_at, 'epoch')
          and x.sender_id <> $1 and x.deleted_at is null)) c from conversation_members cm where cm.user_id = $1 and cm.left_at is null`, [a.userId]))[0]?.n ?? 0);

      const referrals = (await q(`select r.id, r.referral_no, r.summary, r.stage, r.follow_up_date, r.created_at, (r.receiving_business_id = $1) incoming, b.display_name other
          from referrals r join businesses b on b.id = case when r.receiving_business_id = $1 then r.referring_business_id else r.receiving_business_id end
          where (r.receiving_business_id = $1 or r.referring_business_id = $1) and r.stage <> all($2::text[])
          order by (r.receiving_business_id = $1 and r.stage = 'submitted') desc, r.created_at desc limit 5`, [biz, OPEN_REFERRAL]))
        .map(r => ({ id: r.id, number: r.referral_no, summary: r.summary, stage: r.stage, followUp: r.follow_up_date, incoming: r.incoming, other: r.other,
          needsYou: r.incoming && r.stage === 'submitted' }));
      const referralsAwaiting = Number((await q(`select count(*) n from referrals where receiving_business_id = $1 and stage = 'submitted'`, [biz]))[0].n);

      const grants = (await q(`select id, title, issuer, close_date, url, origin, created_at from grant_leads where business_id = $1 and project_id is null order by created_at desc limit 5`, [biz]))
        .map(r => ({ id: r.id, title: r.title, issuer: r.issuer, closeDate: r.close_date, url: r.url, origin: r.origin, savedAt: r.created_at }));
      const feedNew = (await q(`select c.feed_id, c.retrieved_at, jsonb_array_length(c.records) n from grant_feed_cache c where c.retrieved_at > now() - interval '7 days'`))
        .map(r => ({ feedId: r.feed_id, retrievedAt: r.retrieved_at, records: r.n }));

      const contracts = (await q(`select id, title, agency, solicitation_no, due_at, status, source_url from gov_bids where business_id = $1 and status in ('watching','preparing')
          and (due_at is null or due_at > now()) order by due_at nulls last limit 5`, [biz]))
        .map(r => ({ id: r.id, title: r.title, agency: r.agency, solicitation: r.solicitation_no, dueAt: r.due_at, status: r.status, url: r.source_url }));

      const lessons = (await q(`select c.id course_id, c.title course, l.id lesson_id, l.title lesson,
            (select count(*) from course_lessons l2 join course_modules m2 on m2.id = l2.module_id where m2.course_id = c.id) total,
            (select count(*) from lesson_progress p join course_lessons l3 on l3.id = p.lesson_id join course_modules m3 on m3.id = l3.module_id where m3.course_id = c.id and p.user_id = $1 and p.completed_at is not null) done
          from courses c join lateral (select l.id, l.title from course_lessons l join course_modules m on m.id = l.module_id
            where m.course_id = c.id and (l.release_at is null or l.release_at <= now())
            and not exists (select 1 from lesson_progress p where p.lesson_id = l.id and p.user_id = $1 and p.completed_at is not null) order by m.position, l.position limit 1) l on true
          where c.status = 'published' order by done desc, c.created_at desc limit 3`, [a.userId]))
        .map(r => ({ courseId: r.course_id, course: r.course, nextLessonId: r.lesson_id, nextLesson: r.lesson, done: Number(r.done), total: Number(r.total),
          why: Number(r.done) > 0 ? 'Continue where you left off' : 'New course in the Classroom' }));

      const posts = async (kind: string, others: boolean) => (await q(`select p.id, p.body, p.published_at, coalesce(b.display_name, u.display_name) author
          from posts p left join businesses b on b.id = p.business_id left join users u on u.id = p.author_user_id
          where p.kind = $1 and p.status = 'published' and p.deleted_at is null and p.published_at > now() - interval '30 days' ${others ? 'and p.business_id is distinct from $2' : 'and $2::uuid is not null'}
          order by p.published_at desc limit 5`, [kind, biz])).map(r => ({ id: r.id, text: String(r.body ?? '').slice(0, 200), publishedAt: r.published_at, author: r.author }));
      const announcements = await posts('announcement', false);
      const collaboration = await posts('collaboration', true);

      const inquiries = (await q(`select i.id, i.kind, i.created_at, l.name listing, coalesce(fb.display_name, 'A member') sender from listing_inquiries i join listings l on l.id = i.listing_id
          left join businesses fb on fb.id = i.from_business_id where i.business_id = $1 and i.status = 'new' order by i.created_at desc limit 5`, [biz]))
        .map(r => ({ id: r.id, kind: r.kind, listing: r.listing, from: r.sender, at: r.created_at }));
      const exchange = (await q(`select e.id, e.kind, e.title, e.created_at, b.display_name business from exchange_posts e join businesses b on b.id = e.business_id
          where e.status = 'open' and e.business_id <> $1 and e.created_at > now() - interval '14 days' order by e.created_at desc limit 5`, [biz]))
        .map(r => ({ id: r.id, kind: r.kind, title: r.title, business: r.business, at: r.created_at }));
      const responses = Number((await q(`select count(*) n from exchange_responses x join exchange_posts e on e.id = x.post_id where e.business_id = $1 and x.status = 'sent'`, [biz]))[0].n);

      const crmTasks = (await q(`select id, title, due_at from crm_tasks where business_id = $1 and status = 'open' and (assigned_to = $2 or assigned_to is null) order by due_at nulls last limit 5`, [biz, a.userId]))
        .map(r => ({ id: r.id, title: r.title, dueAt: r.due_at, kind: 'crm', overdue: !!r.due_at && new Date(r.due_at).getTime() < Date.now() }));
      const grantTasks = (await q(`select k.id, k.title, k.due_on, g.id project_id, g.name from grant_tasks k join grant_projects g on g.id = k.project_id where g.business_id = $1 and k.done_at is null
          order by k.due_on nulls last limit 5`, [biz]))
        .map(r => ({ id: r.id, title: r.title, dueOn: r.due_on, projectId: r.project_id, project: r.name, kind: 'grant' }));
      const taskCount = Number((await q(`select (select count(*) from crm_tasks where business_id = $1 and status = 'open' and (assigned_to = $2 or assigned_to is null))
          + (select count(*) from grant_tasks k join grant_projects g on g.id = k.project_id where g.business_id = $1 and k.done_at is null) n`, [biz, a.userId]))[0].n);

      const shares = (await q(`select (select count(*) from shares where business_id = $1) given, (select count(distinct business_id) from shares where featured_business_id = $1) featured_by`, [biz]))[0];

      return { generatedAt: new Date().toISOString(), member,
        counts: { unreadMessages: unread, referralsAwaiting, newMatches: matches.length, savedGrants: grants.length, openContracts: contracts.length, newInquiries: inquiries.length,
          exchangeResponses: responses, outstandingTasks: taskCount, sharesGiven: Number(shares.given), featuredBy: Number(shares.featured_by) },
        matches, referrals, grants, grantFeeds: feedNew, contracts, lessons, announcements, collaboration, marketplace: { inquiries, exchange, responses },
        tasks: [...crmTasks, ...grantTasks].slice(0, 8),
        note: member ? 'Every number comes from your own records on THE NET.' : 'Business matches open once your membership is active.' };
    });
  });

  // Weekly business development report: actual engagement, introductions and opportunities for the last seven days (or a chosen week ending date).
  app.get('/weekly', { schema: { tags: ['dashboard'], querystring: z.object({ businessId: z.string().uuid(), weekEnding: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }) } }, async (req) => {
    req.requireUser(); const biz = req.query.businessId;
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, biz, ANY_ROLE);
      const end = req.query.weekEnding ? `${req.query.weekEnding}T23:59:59-06:00` : new Date().toISOString();
      const p = [biz, end];
      const n = async (sql: string) => Number((await t.query(sql, p)).rows[0].n);
      const w = `between $2::timestamptz - interval '7 days' and $2::timestamptz`;
      const engagement = {
        postsPublished: await n(`select count(*) n from posts where business_id = $1 and status = 'published' and deleted_at is null and published_at ${w}`),
        reactionsReceived: await n(`select count(*) n from reactions r join posts p on p.id = r.post_id where p.business_id = $1 and r.created_at ${w}`),
        commentsReceived: await n(`select count(*) n from comments c join posts p on p.id = c.post_id where p.business_id = $1 and c.status = 'published' and c.created_at ${w}`),
        sharesGiven: await n(`select count(*) n from shares where business_id = $1 and created_at ${w}`),
        sharesReceived: await n(`select count(*) n from shares where featured_business_id = $1 and created_at ${w}`),
      };
      const introductions = {
        requested: await n(`select count(*) n from intro_requests where business_id = $1 and created_at ${w}`),
        receivedAsTarget: await n(`select count(*) n from intro_requests where target_business_id = $1 and created_at ${w}`),
        askedToConnect: await n(`select count(*) n from intro_requests where connector_business_id = $1 and created_at ${w}`),
        oneToOnesHeld: await n(`select count(*) n from one_to_ones where (business_id = $1 or partner_business_id = $1) and status = 'completed' and scheduled_at ${w}`),
        oneToOnesScheduled: await n(`select count(*) n from one_to_ones where (business_id = $1 or partner_business_id = $1) and created_at ${w}`),
      };
      const opportunities = {
        referralsSent: await n(`select count(*) n from referrals where referring_business_id = $1 and created_at ${w}`),
        referralsReceived: await n(`select count(*) n from referrals where receiving_business_id = $1 and created_at ${w}`),
        storefrontInquiries: await n(`select count(*) n from listing_inquiries where business_id = $1 and created_at ${w}`),
        exchangeResponses: await n(`select count(*) n from exchange_responses x join exchange_posts e on e.id = x.post_id where e.business_id = $1 and x.created_at ${w}`),
        grantOpportunitiesSaved: await n(`select count(*) n from grant_leads where business_id = $1 and created_at ${w}`),
        contractOpportunitiesAdded: await n(`select count(*) n from gov_bids where business_id = $1 and created_at ${w}`),
        revenueReported: await n(`select coalesce(sum(amount_cents), 0) n from revenue_reports where business_id = $1 and created_at ${w}`),
      };
      return { businessId: biz, from: new Date(new Date(end).getTime() - 7 * 86400_000).toISOString(), to: new Date(end).toISOString(), engagement, introductions, opportunities,
        note: 'Counts of your own records for these seven days. Revenue reported is what members entered, for information only.' };
    });
  });
};
