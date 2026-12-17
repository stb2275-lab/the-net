import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { bad, conflict, notFound } from '../../lib/errors.js';
import { requireBizRole, requirePerm } from '../../lib/guard.js';
import { notify } from '../../lib/notify.js';
import type { Tx } from '../../db.js';

// Sponsorship join steps (Steven, 16 December 2026: "i need the sponsership clear how to join join within the app. And in the sponsorship, they will have
// access automatically to the documents for the 501c3 information that they will be provided once they have solidified a contract agreement. Then once
// it's approved, then that information will be sent to them. Put that in the portal.")
// 1 apply for a tier, 2 the office uploads the agreement, 3 the sponsor signs it in the portal, 4 the office approves, 5 the 501(c)(3) documents are released.
// THE NET writes no contract or tax text. Every document is a PDF the office uploads.
const uuid = z.string().uuid();
const MAX = 10_000_000;
const pdf = z.object({ title: z.string().trim().min(2).max(160), fileName: z.string().trim().min(1).max(200).regex(/\.pdf$/i, 'PDF files only'), contentBase64: z.string().min(8).max(14_000_000) });

async function leadsOf(t: Tx, b: string) { return (await t.query('select * from app.biz_leads($1) as u', [b])).rows.map(r => r.u as string); }
async function office(t: Tx) { return (await t.query('select u from app.sponsor_office() u')).rows.map(r => r.u as string); }

function readPdf(b64: string) {
  const buf = Buffer.from(b64, 'base64');
  if (!buf.length || buf.length > MAX) throw bad('file_size', 'Upload a PDF of up to 10 MB.');
  if (!buf.subarray(0, 5).toString('latin1').startsWith('%PDF-')) throw bad('not_pdf', 'The file is not a PDF.');
  return { buf, sha256: createHash('sha256').update(buf).digest('hex') };
}

const docView = (d: any) => ({ id: d.id, kind: d.kind, title: d.title, fileName: d.file_name, bytes: d.bytes, sha256: d.sha256, createdAt: d.created_at });
const META = 'id, kind, application_id, title, file_name, bytes, sha256, created_at, retired_at';

export const sponsorshipRoutes: FastifyPluginAsyncZod = async (app) => {
  const enc = (id: string, b: Buffer) => app.crypto.encrypt(b.toString('base64'), 'sdoc:' + id);
  const dec = (id: string, s: string) => Buffer.from(app.crypto.decrypt(s, 'sdoc:' + id), 'base64');

  async function appView(t: Tx, id: string) {
    const a = (await t.query(`select a.*, b.display_name, st.name tier from sponsor_applications a join businesses b on b.id = a.business_id join sponsor_tiers st on st.id = a.tier_id where a.id = $1`, [id])).rows[0];
    if (!a) throw notFound('application');
    const agreement = (await t.query(`select ${META} from sponsor_documents where application_id = $1 and kind = 'agreement' and retired_at is null order by created_at desc limit 1`, [id])).rows[0];
    const nonprofit = (await t.query(`select ${META} from sponsor_documents where kind = 'nonprofit' and retired_at is null order by created_at`)).rows;
    return { id: a.id, businessId: a.business_id, business: a.display_name, tier: a.tier, message: a.message, status: a.status, createdAt: a.created_at,
      agreementSentAt: a.agreement_sent_at, signedAt: a.signed_at, signedName: a.signed_name, signedTitle: a.signed_title, signedAgreementSha256: a.signed_agreement_sha256,
      decidedAt: a.decided_at, decisionNote: a.decision_note, startsOn: a.starts_on, endsOn: a.ends_on, documentsReleasedAt: a.docs_released_at,
      agreement: agreement ? docView(agreement) : null, nonprofitDocuments: nonprofit.map(docView) };
  }

  // Either the office or the applying business. Row level security decides which documents come back.
  app.get('/applications/:id', { schema: { tags: ['sponsors'], params: z.object({ id: uuid }) } }, async (req) => app.db.tx(req.ctx(), async t => {
    req.requireUser();
    const biz = (await t.query('select business_id from sponsor_applications where id = $1', [req.params.id])).rows[0];
    if (!biz) throw notFound('application');
    const ok = (await t.query(`select app.in_biz($1) or app.has_perm('sponsors.manage') ok`, [biz.business_id])).rows[0].ok;
    if (!ok) throw notFound('application');
    return { application: await appView(t, req.params.id) };
  }));

  // Step 2: the office uploads the agreement for this sponsor. A new upload replaces the earlier one until the sponsor signs.
  app.post('/applications/:id/agreement', { bodyLimit: 15_000_000, schema: { tags: ['sponsors'], params: z.object({ id: uuid }), body: pdf } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'sponsors.manage');
      const s = (await t.query('select * from sponsor_applications where id = $1 for update', [req.params.id])).rows[0];
      if (!s) throw notFound('application');
      if (!['pending', 'agreement_sent'].includes(s.status)) throw conflict('agreement_locked', 'The agreement can be sent only before the sponsor signs.');
      const { buf, sha256 } = readPdf(req.body.contentBase64);
      await t.query(`update sponsor_documents set retired_at = now() where application_id = $1 and kind = 'agreement' and retired_at is null`, [s.id]);
      const id = (await t.query('select gen_random_uuid() id')).rows[0].id;
      await t.query(`insert into sponsor_documents(id, kind, application_id, title, file_name, content_type, bytes, sha256, content_enc, uploaded_by) values ($1,'agreement',$2,$3,$4,'application/pdf',$5,$6,$7,$8)`,
        [id, s.id, req.body.title, req.body.fileName, buf.length, sha256, enc(id, buf), a.userId]);
      await t.query(`update sponsor_applications set status = 'agreement_sent', agreement_sent_at = now() where id = $1`, [s.id]);
      for (const u of await leadsOf(t, s.business_id)) await notify(t, { userId: u, event: 'sponsor.agreement', title: 'Your sponsorship agreement is ready to sign', link: `/portal/sponsors?app=${s.id}`, dedupeKey: `spag:${id}:${u}` });
      await audit(t, { actor: a.userId, action: 'sponsor.agreement_sent', targetType: 'sponsor_application', targetId: s.id, detail: { sha256, bytes: buf.length } });
      return { documentId: id, sha256 };
    });
    return reply.code(201).send(out);
  });

  // Step 3: an owner or manager of the sponsoring business signs the exact agreement it was shown, by typed name and title.
  app.post('/applications/:id/sign', { schema: { tags: ['sponsors'], params: z.object({ id: uuid }), body: z.object({ fullName: z.string().trim().min(2).max(120),
    title: z.string().trim().min(2).max(120), agreementSha256: z.string().regex(/^[0-9a-f]{64}$/), agree: z.literal(true) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const s = (await t.query('select * from sponsor_applications where id = $1', [req.params.id])).rows[0];
      if (!s) throw notFound('application');
      await requireBizRole(t, s.business_id, ['owner', 'manager']);
      if (s.status !== 'agreement_sent') throw conflict('not_ready_to_sign', 'There is no agreement waiting for a signature.');
      const doc = (await t.query(`select sha256 from sponsor_documents where application_id = $1 and kind = 'agreement' and retired_at is null order by created_at desc limit 1`, [s.id])).rows[0];
      if (!doc || doc.sha256 !== req.body.agreementSha256) throw conflict('agreement_changed', 'The agreement changed since you opened it. Open the current agreement and sign again.');
      await t.query(`update sponsor_applications set status = 'signed', signed_at = now(), signed_by = $2, signed_name = $3, signed_title = $4, signed_ip = $5, signed_agreement_sha256 = $6 where id = $1`,
        [s.id, a.userId, req.body.fullName, req.body.title, req.ip, doc.sha256]);
      const biz = (await t.query('select display_name from businesses where id = $1', [s.business_id])).rows[0]?.display_name ?? 'A sponsor';
      for (const u of await office(t)) await notify(t, { userId: u, event: 'sponsor.signed', title: `${biz} signed its sponsorship agreement`, link: '/portal/sponsors?view=office', dedupeKey: `spsg:${s.id}:${u}` });
      await audit(t, { actor: a.userId, action: 'sponsor.agreement_signed', targetType: 'sponsor_application', targetId: s.id, detail: { sha256: doc.sha256, name: req.body.fullName } });
      return { ok: true, status: 'signed' };
    });
  });

  // Steps 4 and 5: approval needs a signed agreement. Approving places the sponsor on the site and releases the 501(c)(3) documents with a notice.
  app.post('/applications/:id/decision', { schema: { tags: ['sponsors'], params: z.object({ id: uuid }), body: z.object({ decision: z.enum(['approved', 'declined', 'ended']),
    startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), note: z.string().trim().min(3).max(500) }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'sponsors.manage');
      const s = (await t.query('select * from sponsor_applications where id = $1 for update', [req.params.id])).rows[0];
      if (!s) throw notFound('application');
      if (b.decision === 'approved' && s.status !== 'signed') throw conflict('agreement_not_signed', 'Approve after the sponsor signs the agreement.');
      if (b.decision === 'ended' && s.status !== 'approved') throw conflict('not_active', 'Only an approved sponsorship can be ended.');
      if (b.decision === 'ended' && (await t.query(`select 1 from sponsor_agreements where application_id = $1 and status in ('offered', 'accepted', 'active')`, [s.id])).rowCount) throw conflict('agreement_open', 'End or cancel the open sponsorship agreement first.');
      if (b.decision === 'declined' && !['pending', 'agreement_sent', 'signed'].includes(s.status)) throw conflict('already_decided');
      const released = b.decision === 'approved';
      await t.query(`update sponsor_applications set status = $2, starts_on = coalesce($3, starts_on), ends_on = coalesce($4, ends_on), decided_by = $5, decided_at = now(), decision_note = $6,
        docs_released_at = case when $7 then now() else docs_released_at end where id = $1`, [s.id, b.decision, b.startsOn ?? null, b.endsOn ?? null, a.userId, b.note, released]);
      const np = released ? (await t.query(`select count(*)::int n from sponsor_documents where kind = 'nonprofit' and retired_at is null`)).rows[0].n : 0;
      for (const u of await leadsOf(t, s.business_id)) {
        await notify(t, { userId: u, event: 'sponsor.decision', title: `Your sponsorship was ${b.decision}`, body: b.note, link: `/portal/sponsors?app=${s.id}`, dedupeKey: `sp:${s.id}:${b.decision}:${u}` });
        if (released && np) await notify(t, { userId: u, event: 'sponsor.documents', title: 'Your 501(c)(3) documents are in the portal', link: `/portal/sponsors?app=${s.id}`, dedupeKey: `spdoc:${s.id}:${u}` });
      }
      await audit(t, { actor: a.userId, action: `sponsor.${b.decision}`, targetType: 'sponsor_application', targetId: s.id, detail: { documentsReleased: released ? np : 0 } });
      return { ok: true, documentsReleased: released ? np : 0 };
    });
  });

  // The 501(c)(3) document library the office keeps. Adding a document sends a notice to every sponsor who already has access.
  app.get('/nonprofit-documents', { schema: { tags: ['sponsors'] } }, async (req) => app.db.tx(req.ctx(), async t => {
    await requirePerm(req, t, 'sponsors.manage');
    return { documents: (await t.query(`select ${META} from sponsor_documents where kind = 'nonprofit' and retired_at is null order by created_at`)).rows.map(docView) };
  }));
  app.post('/nonprofit-documents', { bodyLimit: 15_000_000, schema: { tags: ['sponsors'], body: pdf } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'sponsors.manage');
      const { buf, sha256 } = readPdf(req.body.contentBase64);
      const id = (await t.query('select gen_random_uuid() id')).rows[0].id;
      await t.query(`insert into sponsor_documents(id, kind, title, file_name, content_type, bytes, sha256, content_enc, uploaded_by) values ($1,'nonprofit',$2,$3,'application/pdf',$4,$5,$6,$7)`,
        [id, req.body.title, req.body.fileName, buf.length, sha256, enc(id, buf), a.userId]);
      const active = (await t.query(`select id, business_id from sponsor_applications where status = 'approved' and docs_released_at is not null and (ends_on is null or ends_on >= current_date)`)).rows;
      for (const s of active) for (const u of await leadsOf(t, s.business_id))
        await notify(t, { userId: u, event: 'sponsor.documents', title: `New 501(c)(3) document: ${req.body.title}`, link: `/portal/sponsors?app=${s.id}`, dedupeKey: `spnp:${id}:${u}` });
      await audit(t, { actor: a.userId, action: 'sponsor.nonprofit_document_added', targetType: 'sponsor_document', targetId: id, detail: { sha256 } });
      return { documentId: id, sha256 };
    });
    return reply.code(201).send(out);
  });
  app.delete('/nonprofit-documents/:id', { schema: { tags: ['sponsors'], params: z.object({ id: uuid }) } }, async (req) => app.db.tx(req.ctx(), async t => {
    await requirePerm(req, t, 'sponsors.manage');
    const a = req.requireUser();
    const r = await t.query(`update sponsor_documents set retired_at = now() where id = $1 and kind = 'nonprofit' and retired_at is null`, [req.params.id]);
    if (!r.rowCount) throw notFound('document');
    await audit(t, { actor: a.userId, action: 'sponsor.nonprofit_document_retired', targetType: 'sponsor_document', targetId: req.params.id });
    return { ok: true };
  }));

  // Downloads go through row level security: the office, or a sponsor whose step allows that document.
  app.get('/documents/:id/download', { schema: { tags: ['sponsors'], params: z.object({ id: uuid }) } }, async (req, reply) => {
    const a = req.requireUser();
    const d = await app.db.tx(req.ctx(), async t => {
      const row = (await t.query('select * from sponsor_documents where id = $1', [req.params.id])).rows[0];
      if (!row) throw notFound('document');
      await audit(t, { actor: a.userId, action: 'sponsor.document_download', targetType: 'sponsor_document', targetId: row.id });
      return row;
    });
    const buf = dec(d.id, d.content_enc);
    return reply.header('content-type', 'application/pdf').header('cache-control', 'private, no-store')
      .header('content-disposition', `attachment; filename="${d.file_name.replace(/["\r\n]/g, '')}"`).send(buf);
  });
};
