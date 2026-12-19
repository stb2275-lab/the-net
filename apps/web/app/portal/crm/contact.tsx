import { cookies } from 'next/headers';
import Link from 'next/link';
import { MemberLink } from './member-link';
import { redirect } from 'next/navigation';
import { errorText } from '@/lib/api';
import { api } from '@/lib/api';
import { dateParts, money } from '@/lib/format';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick, Check, Tag, human } from '@/components/portal/Kit';
import { AppointmentRow, NewAppointment, MemberRecord } from './appointments';
import { TicketRow, NewTicket } from './tickets';

const KINDS: [string, string][] = [['note', 'Note'], ['call', 'Call'], ['meeting', 'Meeting'], ['email', 'Email'], ['sms', 'Text'], ['social', 'Social'], ['event', 'Event'], ['quote', 'Quote'], ['reply', 'Reply']];

/** One CRM contact: details and permissions, log an activity, a follow-up task, and the contact's timeline, tasks, deals and referrals. */
const TR_STATUS: Record<string, string> = { waiting: 'Waiting for them', in_review: 'Received, THE NET is reviewing it', published: 'Published on your page', not_published: 'Not published', expired: 'Link expired' };
async function askTestimonial(form: FormData) {
  'use server';
  const b = String(form.get('businessId')), c = String(form.get('contactId'));
  if (!/^[0-9a-f-]{36}$/i.test(b) || !/^[0-9a-f-]{36}$/i.test(c)) redirect('/portal/crm');
  const r = await api<{ link: string }>(`/v1/crm/${b}/contacts/${c}/testimonial-request`, { method: 'POST' });
  // Click test P2-W03: the one-time link travels in a short-lived cookie scoped to the CRM, never in the page address or history.
  if (r.ok) (await cookies()).set('thenet_tlink', `${c}|${r.data.link}`, { httpOnly: true, sameSite: 'strict', secure: (process.env.SITE_URL ?? '').startsWith('https://'), path: '/portal/crm', maxAge: 120 });
  redirect(r.ok ? `/portal/crm?contact=${c}&tlink=1#testimonial` : `/portal/crm?contact=${c}&err=${encodeURIComponent((r as any).error ? (errorText(r as any) ?? 'That did not go through.') : 'That did not go through.')}`);
}

export async function ContactDetail({ bizId, id, tlink, mlq }: { bizId: string; id: string; tlink?: string; mlq?: string }) {
  const jar = tlink === '1' ? (await cookies()).get('thenet_tlink')?.value ?? '' : '';
  tlink = jar.startsWith(id + '|') ? jar.slice(id.length + 1) : undefined;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return <div className="panel"><p>This contact link is not complete.</p><Link href="/portal/crm">All contacts</Link></div>;
  const base = `/v1/crm/${bizId}`; const back = `/portal/crm?contact=${id}`;
  const r = await api<any>(`${base}/contacts/${id}`);
  if (!r.ok) return <><ApiNotice error={r} /><Link href="/portal/crm">All contacts</Link></>;
  const { contact: c, timeline, tasks, opportunities, referrals } = r.data;
  // RR-79 (S25-0425): documents kept with this contact or with one of its deals.
  const docs = await api<{ documents: any[] }>(`${base}/documents?contactId=${id}`);
  // RR-114: this contact's appointments, newest first.
  const appts = await api<{ appointments: any[] }>(`${base}/appointments?when=all&contactId=${id}`);
  const treq = await api<{ requests: { id: string; createdAt: string; expiresAt: string; via: string; status: string }[] }>(`${base}/contacts/${id}/testimonial-requests`);
  // RR-116: this contact's support tickets, urgent first.
  const tix = await api<{ tickets: any[] }>(`${base}/tickets?view=all&contactId=${id}`);
  const kb = (n: number) => n < 1024 ? `${n} bytes` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`;
  const name = [c.firstName, c.lastName].filter(Boolean).join(' ') || c.email || c.phone || 'Contact';
  return (
    <div data-testid="crm-contact">
      <p className="small"><Link href="/portal/crm">All contacts</Link></p>
      <h2>{name}</h2>
      <p className="small"><Link href={`/portal/crm?tab=inbox&inboxContact=${id}`} data-testid="contact-inbox">Linked conversations and team notes</Link></p>
      <p className="small muted">{[c.companyName, c.title, c.email, c.phone].filter(Boolean).join(' · ') || 'No company, email or phone on file'}{c.tags?.length ? <> · {c.tags.map((t: string) => <Tag key={t}>{t}</Tag>)}</> : null}</p>
      <div className="grid g2">
        <Act path={`${base}/contacts/${id}`} method="PATCH" back={back} bools={['emailOk', 'smsOk', 'doNotContact']} className="panel">
          <h3>Details and permissions</h3>
          <div className="grid g2"><Field label="First name" name="firstName" defaultValue={c.firstName ?? ''} /><Field label="Last name" name="lastName" defaultValue={c.lastName ?? ''} /></div>
          <div className="grid g2"><Field label="Email" name="email" type="email" defaultValue={c.email ?? ''} /><Field label="Phone" name="phone" defaultValue={c.phone ?? ''} /></div>
          <Field label="Job title" name="title" defaultValue={c.title ?? ''} />
          <Check label="This person agreed to receive email" name="emailOk:b" checked={c.emailOk} />
          <Check label="This person agreed to receive texts" name="smsOk:b" checked={c.smsOk} />
          <Check label="Do not contact" name="doNotContact:b" checked={c.doNotContact} />
          <div className="btns" style={{ marginTop: 10 }}><Btn>Save contact</Btn></div>
        </Act>
        <div>
          <Act path={`${base}/activities`} back={back} className="panel">
            <h3>Log an activity</h3><input type="hidden" name="contactId" value={id} />
            <Pick label="Kind" name="kind" required options={KINDS} defaultValue="note" />
            <Field label="What happened" name="body" type="textarea" rows={3} required />
            <div className="btns"><Btn>Log it</Btn></div>
          </Act>
          <Act path={`${base}/tasks`} back={back} className="panel">
            <h3>Follow-up task</h3><input type="hidden" name="contactId" value={id} />
            <Field label="Task" name="title" required />
            <Field label="Due, Central time" name="dueAt:dt" type="datetime-local" />
            <div className="btns"><Btn kind="line">Add task</Btn></div>
          </Act>
        </div>
      </div>
      <MemberRecord bizId={bizId} contactId={id} />
      <div className="grid g2">
        <NewAppointment bizId={bizId} contactId={id} back={back} />
        <MemberLink bizId={bizId} contact={c} q={mlq} />
        <div className="panel" data-testid="contact-appointments"><h3>Appointments</h3>
          {!appts.ok ? <ApiNotice error={appts} /> : appts.data.appointments.length ? appts.data.appointments.map((a: any) => <AppointmentRow key={a.id} a={a} bizId={bizId} back={back} />)
            : <p className="muted">No appointments with this contact.</p>}
        </div>
      </div>
      {treq.ok ? (
        <div className="panel" id="testimonial" data-testid="testimonial-request">
          <h3>Ask for a testimonial</h3>
          <p className="small">Make a one-time link to a THE NET page where {name} can write a few words about your business and agree to show them. The link works for 30 days. THE NET reviews every testimonial before it appears on your page.</p>
          {tlink && /^https?:\/\/[^\s]+\/testimonial\/[A-Za-z0-9_-]{24,64}$/.test(tlink) ? <div className="flash ok" role="status" data-testid="testimonial-link">Send this link to {name}, by your own email or text: <b style={{ overflowWrap: 'anywhere' }}>{tlink}</b><div className="small">It is shown only now. Make a new one if you lose it.</div></div> : null}
          {!c.archivedAt ? <form action={askTestimonial}><input type="hidden" name="businessId" value={bizId} /><input type="hidden" name="contactId" value={id} /><Btn kind="line">Make a testimonial link</Btn></form> : null}
          {treq.data.requests.map(x => <div key={x.id} className="row small" data-testid="testimonial-request-row"><span>Asked {dateParts(x.createdAt).long}{x.via === 'workflow' ? ' by a workflow' : ''}</span><Tag gold={x.status === 'published'}>{TR_STATUS[x.status] ?? x.status}</Tag></div>)}
        </div>) : null}
      <div className="grid g2">
        <NewTicket bizId={bizId} contactId={id} back={back} />
        <div className="panel" data-testid="contact-tickets"><h3>Support tickets</h3>
          {!tix.ok ? <ApiNotice error={tix} /> : tix.data.tickets.length ? tix.data.tickets.map((x: any) => <TicketRow key={x.id} x={x} bizId={bizId} back={back} />)
            : <p className="muted">No support tickets for this contact.</p>}
        </div>
      </div>
      <div className="grid g2">
        <div className="panel" data-testid="contact-timeline"><h3>Timeline</h3>
          {timeline.length ? timeline.map((e: any) => <div key={e.id} className="row"><div><b>{human(KINDS.find(([k]) => k === e.kind)?.[1] ?? e.kind)}</b> <span className="small muted">{dateParts(e.at).long}</span><p style={{ whiteSpace: 'pre-wrap', margin: '4px 0 0' }}>{e.body}</p></div></div>)
            : <p className="muted">Nothing logged yet.</p>}
        </div>
        <div>
          <div className="panel" data-testid="contact-tasks"><h3>Tasks</h3>
            {tasks.length ? tasks.map((t: any) => <div key={t.id} className="row"><div><b>{t.title}</b><div className="small muted">{human(t.status)}{t.dueAt ? ` · due ${dateParts(t.dueAt).long}` : ''}</div></div>
              {t.status === 'open' ? <Act path={`${base}/tasks/${t.id}`} method="PATCH" back={back} inline><input type="hidden" name="status" value="done" /><Btn kind="quiet">Done</Btn></Act> : null}</div>)
              : <p className="muted">No tasks for this contact.</p>}
          </div>
          <div className="panel" data-testid="contact-documents"><h3>Documents</h3>
            {!docs.ok ? <ApiNotice error={docs} /> : docs.data.documents.length ? docs.data.documents.map((d: any) => <div key={d.id} className="row" data-testid="contact-document"><div>
              <a href={`/api/crm-document/${bizId}/${d.id}`}><b>{d.title}</b></a><div className="small muted">{d.filename} · {kb(d.sizeBytes)} · {dateParts(d.createdAt).long}{d.uploadedByName ? ` · ${d.uploadedByName}` : ''}</div></div>
              <Act path={`${base}/documents/${d.id}`} method="DELETE" back={back} inline><Btn kind="quiet">Remove</Btn></Act></div>)
              : <p className="muted">No documents for this contact.</p>}
            <form action="/api/crm-document/upload" method="post" encType="multipart/form-data" style={{ marginTop: 10 }}>
              <input type="hidden" name="businessId" value={bizId} /><input type="hidden" name="contactId" value={id} />
              <input name="title" placeholder="Title (optional)" aria-label="Document title" maxLength={200} />
              {opportunities.length ? <select name="opportunityId" aria-label="Deal for this document" defaultValue=""><option value="">Not tied to a deal</option>{opportunities.map((o: any) => <option key={o.id} value={o.id}>{o.name}</option>)}</select> : null}
              <input type="file" name="file" aria-label="Document file" required />
              <button className="btn btn-line">Upload</button>
              <p className="small muted">PDF, Word, Excel, PowerPoint, text, CSV, images or ZIP, up to 5 MB.</p>
            </form>
          </div>
          <div className="panel"><h3>Deals</h3>
            {opportunities.length ? opportunities.map((o: any) => <div key={o.id} className="row"><div><b>{o.name}</b><div className="small muted">{human(o.status)} · stage {o.stage}</div></div><span>{o.valueCents != null ? money(o.valueCents) : ''}</span></div>)
              : <p className="muted">No deals for this contact.</p>}
          </div>
          {referrals.length ? <div className="panel"><h3>Referrals</h3>{referrals.map((x: any) => <div key={x.id} className="row"><div><Link href="/portal/referrals"><b>Referral {x.referralNo}</b></Link><div className="small muted">{human(x.stage)} · {dateParts(x.createdAt).long}</div></div></div>)}</div> : null}
        </div>
      </div>
    </div>
  );
}
