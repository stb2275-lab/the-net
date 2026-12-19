import { SponsorAgreements, SponsorPipeline, SponsorRenewalSettings } from '@/components/portal/SponsorAgreements';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { money, dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick, Flash, Tag, StatusTag, human } from '@/components/portal/Kit';
import { PayButton } from '../payments/PayButton';
import { SponsorVendors, SponsorVendorForm } from '@/components/portal/SponsorVendors';
import { SponsorRelationship, SponsorSide, MemberIntros } from '@/components/portal/SponsorRelations';
import { UnderwritingOffice, UnderwritingSide } from '@/components/portal/SponsorUnderwriting';

// Sponsorship join steps (Steven, 16 December 2026): clear steps to join inside the portal; the 501(c)(3) documents are provided once the contract
// agreement is signed and the sponsorship is approved, then they are sent to the sponsor here with a notice. THE NET writes no contract or tax text:
// every document is a PDF the network office uploads.
const HERE = '/portal/sponsors';
const OFFICE = '/portal/sponsors?view=office';
const STEPS: [string, string][] = [
  ['Apply', 'Choose a sponsor tier below and send your application.'],
  ['Receive your agreement', 'The network office reviews the application and places your sponsorship agreement on this page as a PDF.'],
  ['Sign in the portal', 'An owner or manager of your business opens the agreement and signs it here with full name and title.'],
  ['Approval', 'The network office approves the signed agreement and your business joins the sponsor strip on the public site.'],
  ['501(c)(3) documents', 'Your 501(c)(3) documents are released on this page the moment the sponsorship is approved, and you get a notice.'],
];
// The step the business is on now: earlier steps are done. 6 means every step is done; 0 marks none.
const STEP_OF: Record<string, number> = { pending: 2, agreement_sent: 3, signed: 4, approved: 6, ended: 6, declined: 0 };
const WAITING: Record<string, string> = {
  pending: 'Your application is with the network office. Your agreement will appear here for signing.',
  agreement_sent: 'Your agreement is ready. Open it, then sign below.',
  signed: 'Signed. The network office is reviewing it for approval.',
  approved: 'Approved. Your 501(c)(3) documents are below.',
  declined: 'This application was declined.',
  ended: 'This sponsorship has ended.',
};
const kb = (n: number) => n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`;
const docHref = (id: string) => `/api/sponsor-documents/${id}`;

async function pdfBody(form: FormData, back: string) {
  const file = form.get('file');
  const title = String(form.get('title') ?? '').trim();
  const fail = (m: string): never => redirect(`${back}${back.includes('?') ? '&' : '?'}err=${encodeURIComponent(m)}`);
  if (!(file instanceof File) || !file.size) fail('Choose a PDF file.');
  const f = file as File;
  if (!/\.pdf$/i.test(f.name)) fail('Upload a PDF file.');
  if (f.size > 10_000_000) fail('Upload a PDF of up to 10 MB.');
  if (title.length < 2) fail('Give the document a title.');
  return { title, fileName: f.name, contentBase64: Buffer.from(await f.arrayBuffer()).toString('base64') };
}

async function uploadAgreement(form: FormData) {
  'use server';
  const id = String(form.get('applicationId'));
  const back = `${OFFICE}&app=${id}`;
  const body = await pdfBody(form, back);
  const r = await api<any>(`/v1/sponsorship/applications/${id}/agreement`, { method: 'POST', body, timeoutMs: 60_000 });
  revalidatePath(HERE);
  redirect(`${back}&${r.ok ? 'ok=' + encodeURIComponent('The agreement is on the sponsor page and the sponsor was notified.') : 'err=' + encodeURIComponent(r.message ?? r.error)}`);
}

async function uploadNonprofit(form: FormData) {
  'use server';
  const body = await pdfBody(form, OFFICE);
  const r = await api<any>('/v1/sponsorship/nonprofit-documents', { method: 'POST', body, timeoutMs: 60_000 });
  revalidatePath(HERE);
  redirect(`${OFFICE}&${r.ok ? 'ok=' + encodeURIComponent('Added to the 501(c)(3) documents. Approved sponsors were notified.') : 'err=' + encodeURIComponent(r.message ?? r.error)}`);
}

function Steps({ at }: { at: number }) {
  return (
    <ol className="sp-steps">
      {STEPS.map(([h, p], i) => {
        const n = i + 1; const state = at === 0 ? 'todo' : n < at ? 'done' : n === at ? 'now' : 'todo';
        return <li key={h} className={`sp-step ${state}`} aria-current={state === 'now' ? 'step' : undefined}><span className="num">{n}</span><div><b>{h}</b><p className="small">{p}</p>{state === 'done' ? <span className="sr-only">Done</span> : null}</div></li>;
      })}
    </ol>
  );
}

function Doc({ d }: { d: any }) {
  return <div className="row"><span><b>{d.title}</b><span className="small muted"> · {d.fileName} · {kb(d.bytes)}</span></span><a className="btn btn-line" href={docHref(d.id)}>Download PDF</a></div>;
}

async function SponsorView({ id, me }: { id: string; me: string }) {
  const [r, pay] = await Promise.all([api<{ application: any }>(`/v1/sponsorship/applications/${id}`), api<{ mode: string }>('/v1/payments/status')]);
  if (!r.ok) return <ApiNotice error={r} />;
  const a = r.data.application;
  const back = `${HERE}?app=${a.id}`;
  return (
    <div className="panel" id="application">
      <div className="row"><h2 style={{ margin: 0 }}>{a.tier} sponsorship</h2><Tag gold>{human(a.status)}</Tag></div>
      <p>{WAITING[a.status] ?? ''}</p>
      <Steps at={STEP_OF[a.status] ?? 0} />
      {a.agreement ? <><h3>Sponsorship agreement</h3><Doc d={a.agreement} /></> : null}
      {a.status === 'agreement_sent' && a.agreement ? (
        <Act path={`/v1/sponsorship/applications/${a.id}/sign`} back={back} className="sp-sign">
          <h3>Sign the agreement</h3>
          <input type="hidden" name="agreementSha256" value={a.agreement.sha256} />
          <div className="grid g2"><Field label="Full name" name="fullName" defaultValue={me} required /><Field label="Title at your business" name="title" required /></div>
          <label className="check"><input type="checkbox" name="agree:b" value="true" required /> I have read the agreement above and sign it for my business.</label>
          <Btn kind="gold">Sign agreement</Btn>
        </Act>) : null}
      {a.signedAt ? <p className="small muted">Signed by {a.signedName}, {a.signedTitle}, on {dateParts(a.signedAt).long}.</p> : null}
      {a.status === 'approved' || a.status === 'ended' ? (
        <><h3>501(c)(3) documents</h3>{a.nonprofitDocuments.length ? a.nonprofitDocuments.map((d: any) => <Doc key={d.id} d={d} />)
          : <p className="muted">{a.status === 'ended' ? 'Access to the documents closed when the sponsorship ended.' : 'The network office has not added documents yet. You will get a notice when it does.'}</p>}</>) : null}
      {a.status === 'approved' && pay.ok && pay.data.mode === 'test' ? <><h3>Sponsorship payment</h3>
        <PayButton purpose="sponsorship" back={back} label="Pay sponsorship by card" fields={{ applicationId: a.id }} /></> : null}
      {a.decisionNote ? <p className="small">Note from the network office: {a.decisionNote}</p> : null}
    </div>
  );
}

const INQ_STAGE: Record<string, string> = { inquiry: 'Inquiry', conversation: 'Conversation', proposal_sent: 'Proposal sent', closed: 'Closed' };
async function OfficeView({ app: pick, rel }: { app?: string; rel?: string }) {
  const [apps, docs] = await Promise.all([api<{ applications: any[] }>('/v1/spotlight/sponsors/applications'), api<{ documents: any[] }>('/v1/sponsorship/nonprofit-documents')]);
  if (!apps.ok) return <ApiNotice error={apps} />;
  const list = apps.data.applications;
  const chosen = pick ? await api<{ application: any }>(`/v1/sponsorship/applications/${pick}`) : null;
  const a = chosen && chosen.ok ? chosen.data.application : null;
  const back = a ? `${OFFICE}&app=${a.id}` : rel ? `${OFFICE}&rel=${rel}` : OFFICE;
  const inq = await api<{ inquiries: any[] }>('/v1/spotlight/sponsors/inquiries');
  return (
    <>
      {rel ? <SponsorRelationship biz={rel} back={back} /> : null}
      {rel ? <UnderwritingOffice biz={rel} back={back} /> : null}
      {inq.ok ? <div className="panel" id="inquiries" data-testid="sp-inquiries"><h2>Inquiries from the sponsor page</h2>
        {inq.data.inquiries.length ? inq.data.inquiries.map(i => <div key={i.id} className="row" style={{ alignItems: 'flex-start' }} data-testid="sp-inquiry-row">
          <div><b>{i.company}</b> <Tag>{INQ_STAGE[i.stage] ?? i.stage}</Tag><div className="small">{i.contactName} · {i.email}{i.phone ? ` · ${i.phone}` : ''}{i.interest ? ` · interested in ${i.interest}` : ''}</div>
            {i.message ? <div className="small muted">{i.message}</div> : null}{i.manager ? <div className="small muted">Sponsor manager: {i.manager}</div> : null}{i.closeReason ? <div className="small muted">Closed: {i.closeReason}</div> : null}</div>
          {i.stage !== 'closed' ? <span style={{ display: 'grid', gap: 6 }}>
            {i.stage === 'inquiry' ? <Act path={`/v1/spotlight/sponsors/inquiries/${i.id}`} back={OFFICE} inline><input type="hidden" name="stage" value="conversation" /><Btn kind="line">Start the conversation</Btn></Act> : null}
            {i.stage === 'conversation' ? <Act path={`/v1/spotlight/sponsors/inquiries/${i.id}`} back={OFFICE} inline><input type="hidden" name="stage" value="proposal_sent" /><Btn kind="line">Proposal sent</Btn></Act> : null}
            <Act path="/v1/spotlight/sponsors/touchpoints" back={OFFICE}><input type="hidden" name="inquiryId" value={i.id} /><input type="hidden" name="kind" value="call" />
              <input type="hidden" name="happenedOn" value={new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date())} />
              <div style={{ display: 'flex', gap: 6, alignItems: 'end' }}><Field label="Log a call today" name="note" required /><Btn kind="quiet">Log</Btn></div></Act>
            <Act path={`/v1/spotlight/sponsors/inquiries/${i.id}`} back={OFFICE}><input type="hidden" name="stage" value="closed" /><div style={{ display: 'flex', gap: 6, alignItems: 'end' }}><Field label="Why it's closed" name="closeReason" required /><Btn kind="quiet">Close</Btn></div></Act>
          </span> : null}</div>) : <p className="muted">No inquiries yet.</p>}</div> : null}
      <div className="grid g2">
        <div className="panel"><h2>Sponsor applications</h2>{list.length ? list.map(x => (
          <div key={x.id} className="row"><span><b>{x.business}</b> <Tag gold>{x.tier}</Tag></span><span><StatusTag kind="sponsor" status={x.status} /> <a href={`${OFFICE}&app=${x.id}`}>Open</a></span></div>))
          : <p className="muted">No sponsor applications.</p>}</div>
        <div className="panel"><h2>501(c)(3) documents</h2>
          <p className="small muted">Released only to sponsors with a signed agreement and an approved sponsorship.</p>
          {docs.ok ? docs.data.documents.map(d => (
            <div key={d.id} className="row"><span><b>{d.title}</b><span className="small muted"> · {d.fileName} · {kb(d.bytes)}</span></span>
              <span><a href={docHref(d.id)}>Download</a> <Act path={`/v1/sponsorship/nonprofit-documents/${d.id}`} method="DELETE" back={OFFICE} inline><Btn kind="quiet">Remove</Btn></Act></span></div>)) : <ApiNotice error={docs} />}
          <form action={uploadNonprofit} className="stack" style={{ marginTop: 12 }}>
            <Field label="Document title" name="title" required />
            <label>PDF file<input type="file" name="file" accept="application/pdf,.pdf" required /></label>
            <Btn kind="line">Add document</Btn>
          </form>
        </div>
      </div>
      {a ? (
        <div className="panel" id="application">
          <div className="row"><h2 style={{ margin: 0 }}>{a.business} · {a.tier}</h2><StatusTag kind="sponsor" status={a.status} gold /></div>
          {a.message ? <p>{a.message}</p> : null}
          <Steps at={STEP_OF[a.status] ?? 0} />
          {a.agreement ? <><h3>Agreement sent</h3><Doc d={a.agreement} /></> : null}
          {a.signedAt ? <p className="small">Signed by {a.signedName}, {a.signedTitle}, on {dateParts(a.signedAt).long}. Signed file fingerprint {String(a.signedAgreementSha256).slice(0, 16)}.</p> : null}
          {a.status === 'pending' || a.status === 'agreement_sent' ? (
            <form action={uploadAgreement} className="stack">
              <h3>{a.agreement ? 'Replace the agreement' : 'Send the agreement'}</h3>
              <input type="hidden" name="applicationId" value={a.id} />
              <Field label="Agreement title" name="title" required />
              <label>Agreement PDF<input type="file" name="file" accept="application/pdf,.pdf" required /></label>
              <Btn kind="gold">Send agreement for signature</Btn>
            </form>) : null}
          {a.status === 'signed' || a.status === 'approved' || a.status === 'pending' || a.status === 'agreement_sent' ? (
            <Act path={`/v1/sponsorship/applications/${a.id}/decision`} back={back} className="stack">
              <h3>Decision</h3>
              <div className="grid g3">
                <Pick label="Decision" name="decision" required options={a.status === 'signed' ? [['approved', 'Approve and release documents'], ['declined', 'Decline']] : a.status === 'approved' ? [['ended', 'End sponsorship']] : [['declined', 'Decline']]} />
                <Field label="Starts on" name="startsOn" type="date" /><Field label="Ends on" name="endsOn" type="date" />
              </div>
              <Field label="Note to the sponsor" name="note" required />
              {a.status === 'pending' || a.status === 'agreement_sent' ? <p className="small muted">Approval opens once the sponsor signs the agreement.</p> : null}
              <Btn kind="line">Record decision</Btn>
            </Act>) : null}
        </div>) : null}
      <SponsorPipeline office={OFFICE} />
      <SponsorRenewalSettings back={back} />
      <SponsorAgreements back={back} />
    </>
  );
}

export default async function Sponsors({ searchParams }: { searchParams: SP }) {
  const sp = (await searchParams) as Awaited<SP> & { view?: string; app?: string; rel?: string };
  const { me, biz } = await portalContext(HERE);
  const officeCheck = await api<{ documents: any[] }>('/v1/sponsorship/nonprofit-documents');
  const isOffice = officeCheck.ok;
  const office = isOffice && sp.view === 'office';
  const [tiers, current, apps] = await Promise.all([api<{ tiers: any[] }>('/v1/spotlight/sponsors/tiers'), api<{ sponsors: any[] }>('/v1/spotlight/sponsors/current'),
    biz ? api<{ applications: any[] }>(`/v1/spotlight/sponsors/applications?businessId=${biz.id}`) : null]);
  const mine = apps && apps.ok ? apps.data.applications : [];
  const open = mine.find(a => ['pending', 'agreement_sent', 'signed'].includes(a.status));
  const focus = typeof sp.app === 'string' && mine.some(a => a.id === sp.app) ? sp.app : (open ?? mine.find(a => a.status === 'approved'))?.id;
  return (
    <>
      <Title sub="How to become a sponsor of THE NET, start to finish, inside the portal. Applying takes no payment. Every sponsor package includes a paid membership for your business, for as long as the sponsorship runs.">Sponsors</Title>
      <Flash sp={sp} />
      {isOffice ? <div className="row" style={{ marginBottom: 12 }}><span className="small muted">You manage sponsors for the network office.</span>
        {office ? <a className="btn btn-line" href={HERE}>Sponsor view</a> : <a className="btn btn-line" href={OFFICE}>Office view</a>}</div> : null}
      {office ? <OfficeView app={typeof sp.app === 'string' ? sp.app : undefined} rel={typeof sp.rel === 'string' && /^[0-9a-f-]{36}$/.test(sp.rel) ? sp.rel : undefined} /> : (
        <>
          {biz ? <MemberIntros businessId={biz.id} back={HERE} /> : null}
          {focus ? <SponsorView id={focus} me={me.user.displayName} /> : (
            <div className="panel"><h2>How to become a sponsor</h2><Steps at={biz ? 1 : 0} /></div>)}
          <div className="grid g2">
            {biz && tiers.ok && tiers.data.tiers.length && !open ? (
              <Act path="/v1/spotlight/sponsors/applications" back={HERE} className="panel"><h2>Step 1: apply to sponsor</h2><input type="hidden" name="businessId" value={biz.id} />
                <Pick label="Tier" name="tierId" options={tiers.data.tiers.map(t => [t.id, t.name] as [string, string])} required /><Field label="Message to the network office" name="message" type="textarea" rows={3} /><Btn kind="gold">Apply</Btn></Act>)
              : !biz ? <div className="panel"><h2>Step 1: apply to sponsor</h2><p>Sponsorship is applied for by a business on THE NET. <a href="/join">Sign up your business</a> first, then return here. You do not need to pay dues first: the sponsor package includes membership.</p></div> : null}
            <div className="panel"><h2>Tiers</h2>{!tiers.ok ? <ApiNotice error={tiers} /> : tiers.data.tiers.length ? tiers.data.tiers.map(t => (
              <div key={t.id} className="row" style={{ alignItems: 'flex-start' }}><div><b>{t.name}</b><div className="small muted">{t.priceCents != null ? `${money(t.priceCents)} per ${t.interval}` : 'Price set by the network office'}</div>
                {(t.benefits ?? []).length ? <p className="small">{t.benefits.join('. ')}</p> : null}</div></div>)) : <p className="muted">The network office has not published tiers yet.</p>}</div>
          </div>
          {biz && mine.some(a => a.status === 'approved' || a.status === 'ended') ? <SponsorSide businessId={biz.id} back={HERE} /> : null}
          {biz ? <UnderwritingSide businessId={biz.id} back={HERE} /> : null}
          {biz && mine.some(a => a.status === 'approved' || a.status === 'ended') ? <SponsorAgreements businessId={biz.id} canAccept={biz.role === 'owner'} back={HERE} live={mine.some(a => a.status === 'approved')} /> : null}
          <div className="grid g2">
            <div className="panel"><h2>Your applications</h2>{mine.length ? mine.map(a => (
              <div key={a.id} className="row"><span><b>{a.tier}</b><span className="small muted"> · {dateParts(a.createdAt).long}</span></span><span><StatusTag kind="sponsor" status={a.status} gold /> <a href={`${HERE}?app=${a.id}#application`}>Open</a></span></div>)) : <p className="muted">No applications.</p>}</div>
            {biz && (biz.role === 'owner' || biz.role === 'manager') ? <SponsorVendorForm businessId={biz.id} back={HERE} /> : null}
          </div>
          <SponsorVendors />
        </>)}
    </>
  );
}
