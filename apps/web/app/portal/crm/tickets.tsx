import Link from 'next/link';
import { api } from '@/lib/api';
import { dateParts } from '@/lib/format';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Tag } from '@/components/portal/Kit';

// RR-116 (C21-0296; matching member app R-121): customer support tickets on CRM contacts.
export const PRIORITIES: [string, string][] = [['urgent', 'Urgent'], ['high', 'High'], ['normal', 'Normal'], ['low', 'Low']];
export const CHANNELS: [string, string][] = [['email', 'Email'], ['phone', 'Phone'], ['in_person', 'In person'], ['website', 'Website'], ['message', 'THE NET message'], ['other', 'Other']];
const STATUS: Record<string, string> = { open: 'Open', waiting: 'Waiting on customer', resolved: 'Resolved', closed: 'Closed' };
const MOVES: Record<string, [string, string][]> = {
  open: [['waiting', 'Waiting on customer'], ['resolved', 'Resolve']], waiting: [['open', 'Back to Open'], ['resolved', 'Resolve']],
  resolved: [['closed', 'Close'], ['open', 'Reopen']], closed: [['open', 'Reopen']],
};
const label = (list: [string, string][], v: string) => list.find(x => x[0] === v)?.[1] ?? v;

/** One ticket: subject, priority, channel, status, dated notes, the allowed status moves, and edit. */
export async function TicketRow({ x, bizId, back, showContact }: { x: any; bizId: string; back: string; showContact?: boolean }) {
  const base = `/v1/crm/${bizId}/tickets/${x.id}`;
  const one = await api<any>(base);
  const notes: any[] = one.ok ? one.data.notes : [];
  const opened = dateParts(x.createdAt);
  return (
    <div className="row" data-testid="ticket" style={{ alignItems: 'flex-start' }}>
      <div style={{ flex: 1 }}>
        <b>{x.subject}</b> <Tag>{STATUS[x.status] ?? x.status}</Tag> <Tag gold={x.priority === 'urgent'}>{label(PRIORITIES, x.priority)} priority</Tag>
        <div className="small muted">Opened {opened.full} at {opened.time} · by {label(CHANNELS, x.channel)}{x.resolvedAt ? ` · resolved ${dateParts(x.resolvedAt).full}` : ''}
          {showContact ? <> · <Link href={`/portal/crm?contact=${x.contactId}`}>{x.contactName ?? 'Contact'}</Link></> : null}</div>
        {x.description ? <p className="small" style={{ whiteSpace: 'pre-wrap', margin: '4px 0' }}>{x.description}</p> : null}
        {notes.length ? <ul className="small" data-testid="ticket-notes" style={{ margin: '4px 0' }}>{notes.map(n => { const d = dateParts(n.createdAt); return <li key={n.id}><span className="muted">{d.full} at {d.time}:</span> <span style={{ whiteSpace: 'pre-wrap' }}>{n.body}</span></li>; })}</ul> : null}
        <details><summary className="small">Add a note</summary>
          <Act path={`${base}/notes`} back={back}><Field label="Ticket note" name="body" type="textarea" rows={2} required /><Btn kind="line">Save note</Btn></Act></details>
        <details><summary className="small">Edit</summary>
          <Act path={base} method="PATCH" back={back}>
            <Field label="What the customer needs" name="subject" defaultValue={x.subject} required />
            <div className="grid g2"><Pick label="Ticket priority" name="priority" required options={PRIORITIES} defaultValue={x.priority} /><Pick label="Came in by" name="channel" required options={CHANNELS} defaultValue={x.channel} /></div>
            <Field label="Details" name="description" type="textarea" rows={2} defaultValue={x.description ?? ''} />
            <Btn kind="line">Save changes</Btn>
          </Act></details>
      </div>
      <div className="btns" style={{ flexDirection: 'column', alignItems: 'flex-end' }}>
        {(MOVES[x.status] ?? []).map(([s, l]) => <Act key={s} path={base} method="PATCH" back={back} inline><input type="hidden" name="status" value={s} /><Btn kind="quiet">{l}</Btn></Act>)}
      </div>
    </div>
  );
}

/** The form for a new ticket on one contact. */
export function NewTicket({ bizId, contactId, back }: { bizId: string; contactId: string; back: string }) {
  return (
    <Act path={`/v1/crm/${bizId}/tickets`} back={back} className="panel"><h3>New support ticket</h3>
      <input type="hidden" name="contactId" value={contactId} />
      <Field label="What the customer needs" name="subject" required />
      <div className="grid g2"><Pick label="Ticket priority" name="priority" required options={PRIORITIES} defaultValue="normal" /><Pick label="Came in by" name="channel" required options={CHANNELS} defaultValue="email" /></div>
      <Field label="Details" name="description" type="textarea" rows={2} />
      <div className="btns"><Btn>Open ticket</Btn></div>
    </Act>
  );
}

const VIEWS: [string, string][] = [['active', 'Open and waiting'], ['resolved', 'Resolved'], ['closed', 'Closed'], ['all', 'All']];

export async function TicketsTab({ bizId, view }: { bizId: string; view?: string }) {
  const v = VIEWS.some(x => x[0] === view) ? view! : 'active';
  const back = `/portal/crm?tab=tickets${v === 'active' ? '' : `&view=${v}`}`;
  const r = await api<{ counts: Record<string, number>; tickets: any[] }>(`/v1/crm/${bizId}/tickets?view=${v}`);
  return (
    <div className="panel" data-testid="tickets-tab">
      {r.ok ? <nav className="chips" style={{ marginBottom: 12 }}>
        {VIEWS.map(([k, l]) => <a key={k} className="chip" aria-current={v === k ? 'true' : undefined} href={`/portal/crm?tab=tickets${k === 'active' ? '' : `&view=${k}`}`}>{l} ({r.data.counts[k] ?? 0})</a>)}
      </nav> : null}
      <p className="small muted">Urgent first, then oldest first. Open a ticket from a contact's page. Each change is logged on that contact's timeline.</p>
      {!r.ok ? <ApiNotice error={r} /> : r.data.tickets.length ? r.data.tickets.map(x => <TicketRow key={x.id} x={x} bizId={bizId} back={back} showContact />)
        : <Empty title="No tickets in this view" />}
    </div>
  );
}
