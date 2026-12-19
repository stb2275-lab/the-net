import Link from 'next/link';
import { randomUUID } from 'node:crypto';
import { api } from '@/lib/api';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Check, Field, Pick, Tag } from '@/components/portal/Kit';
import { dateParts } from '@/lib/format';

// RR-203 (V30 0056 port): link one of your own member conversations to a CRM contact and keep private team notes on it.
// The link never shows the conversation to the team: only people in the conversation read or send its messages.
type Thread = { id: string; contactId: string; contactName: string; conversationId: string | null; canEdit: boolean; status: string; noteCount: number; updatedAt: string };
type Note = { id: string; authorId: string | null; body: string | null; createdAt: string };
export type InboxSP = { conversation?: string; inboxContact?: string; thread?: string; inboxStatus?: string; inboxPage?: string; notePage?: string; optionPage?: string; q?: string };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES = ['open', 'pending', 'resolved', 'archived'];
const LABEL: Record<string, string> = { all: 'All', open: 'Open', pending: 'Waiting', resolved: 'Resolved', archived: 'Archived' };
const offset = (s?: string) => Math.min(100000, Math.max(0, Math.floor(Number(s) || 0)));
const pick = (s?: string) => (typeof s === 'string' && uuid.test(s) ? s : null);

export async function InboxTab({ bizId, role, userId, sp }: { bizId: string; role: string; userId: string; sp: InboxSP }) {
  const b = `/v1/crm/${bizId}/inbox`;
  const conversation = pick(sp.conversation), contact = pick(sp.inboxContact), thread = pick(sp.thread);
  const filter = STATUSES.includes(sp.inboxStatus ?? '') ? sp.inboxStatus! : null;
  const page = offset(sp.inboxPage), notePage = offset(sp.notePage), optionPage = offset(sp.optionPage), q = (typeof sp.q === 'string' ? sp.q : '').slice(0, 120);
  const url = (change: Record<string, string | null> = {}) => {
    const e: Record<string, string | null> = { tab: 'inbox', conversation, inboxContact: contact, thread, inboxStatus: filter, inboxPage: page ? String(page) : null, notePage: notePage ? String(notePage) : null, optionPage: optionPage ? String(optionPage) : null, q: q || null, ...change };
    return '/portal/crm?' + new URLSearchParams(Object.entries(e).filter((x): x is [string, string] => x[1] !== null)).toString();
  };
  const qs = new URLSearchParams({ offset: String(page), ...(contact ? { contactId: contact } : {}), ...(conversation ? { conversationId: conversation } : {}), ...(filter ? { status: filter } : {}) });
  const write = ['owner', 'manager', 'sales_rep'].includes(role);
  const [list, options, detail] = await Promise.all([
    api<{ threads: Thread[]; hasMore: boolean }>(`${b}?${qs}`),
    conversation && write ? api<{ contacts: { id: string; name: string }[]; hasMore: boolean }>(`${b}/options?${new URLSearchParams({ conversationId: conversation, ...(q ? { q } : {}), offset: String(optionPage) })}`) : Promise.resolve(null),
    thread ? api<{ thread: Thread; notes: Note[]; hasMore: boolean }>(`${b}/${thread}?offset=${notePage}`) : Promise.resolve(null)]);
  const d = detail?.ok ? detail.data : null;
  const messages = d?.thread.conversationId ? await api<{ messages: { id: string; body: string | null; senderId: string; createdAt: string; deleted: boolean; attachmentAssetId: string | null }[] }>(`/v1/messages/conversations/${d.thread.conversationId}/messages?limit=50`) : null;
  return (
    <>
      <div className="panel" data-testid="crm-inbox">
        <h2>Conversation inbox</h2>
        <p>Link a member conversation you are in to one of your CRM contacts, then keep private team notes on it. Only the people in the conversation can read or send its messages. Team notes stay inside your CRM and are never sent to anyone.</p>
        <div className="btns"><Link className="btn quiet" href="/portal/messages">Choose a conversation in Messages</Link>{conversation || contact || filter ? <Link className="btn quiet" href="/portal/crm?tab=inbox">Show every linked conversation</Link> : null}</div>
      </div>
      {options ? (
        <section className="panel" data-testid="inbox-link">
          <h3>Link this conversation to a CRM contact</h3>
          <form method="get" action="/portal/crm" className="row" style={{ gap: 8 }}><input type="hidden" name="tab" value="inbox" /><input type="hidden" name="conversation" value={conversation!} />
            <input name="q" defaultValue={q} placeholder="Search your contacts" aria-label="Search your contacts" /><button className="btn quiet" type="submit">Search</button></form>
          {!options.ok ? <ApiNotice error={options} /> : options.data.contacts.length ? (<>
            <Act path={b} back={url()} next="/portal/crm?tab=inbox&thread={id}" bools={['confirm']}>
              <input type="hidden" name="conversationId" value={conversation!} />
              <Pick name="contactId" label="Your CRM contact for this person" options={options.data.contacts.map(c => [c.id, c.name] as [string, string])} required />
              <Check name="confirm:b" label="This is the right contact. I understand my team sees my notes, not the messages." />
              <Btn>Link conversation</Btn>
            </Act>
            <div className="btns">{optionPage > 0 ? <Link href={url({ optionPage: String(Math.max(0, optionPage - 50)) })}>Previous contacts</Link> : null}{options.data.hasMore ? <Link href={url({ optionPage: String(optionPage + 50) })}>More contacts</Link> : null}</div>
          </>) : <p className="muted">None of your contacts match the person in this conversation. Add them as a contact first, or try another search.</p>}
        </section>) : null}
      <div className="grid g2">
        <section className="panel" data-testid="inbox-threads">
          <h3>Linked conversations</h3>
          <div className="chips">{['all', ...STATUSES].map(x => <Link key={x} className="chip" aria-current={(filter ?? 'all') === x ? 'true' : undefined} href={url({ inboxStatus: x === 'all' ? null : x, inboxPage: null, thread: null, notePage: null })}>{LABEL[x]}</Link>)}</div>
          {!list.ok ? <ApiNotice error={list} /> : list.data.threads.length ? list.data.threads.map(x => (
            <div key={x.id} className="row" data-testid="inbox-thread"><Link href={url({ thread: x.id, notePage: null })}><b>{x.contactName}</b><div className="small muted">{x.noteCount === 1 ? '1 team note' : `${x.noteCount} team notes`} · {dateParts(x.updatedAt).long}</div></Link><Tag gold={x.status === 'open'}>{LABEL[x.status] ?? x.status}</Tag></div>))
            : <p className="muted">No linked conversations here yet.</p>}
          {list.ok ? <div className="btns">{page > 0 ? <Link href={url({ inboxPage: String(Math.max(0, page - 50)) })}>Previous</Link> : null}{list.data.hasMore ? <Link href={url({ inboxPage: String(page + 50) })}>More</Link> : null}</div> : null}
        </section>
        <section className="panel" data-testid="inbox-detail">
          {detail && !detail.ok ? <ApiNotice error={detail} /> : d ? (<>
            <h2>{d.thread.contactName}</h2>
            <p className="small"><Link href={`/portal/crm?contact=${d.thread.contactId}`}>Open the CRM contact</Link></p>
            {d.thread.canEdit ? <Act path={`${b}/${d.thread.id}`} method="PATCH" back={url()}><Pick name="status" label="Status" options={STATUSES.map(s => [s, LABEL[s]!] as [string, string])} defaultValue={d.thread.status} required /><Btn kind="line">Save status</Btn></Act> : null}
            <h3>The conversation</h3>
            {messages ? messages.ok ? (<>
              {messages.data.messages.map(m => <div key={m.id} className="row small" style={{ display: 'block' }}><b>{m.senderId === userId ? 'You' : 'Them'}</b> {m.deleted ? 'Message removed' : m.body ?? 'Message unavailable'}{m.attachmentAssetId ? ' · attachment in Messages' : ''}<div className="muted">{dateParts(m.createdAt).long} {dateParts(m.createdAt).time}</div></div>)}
              <p className="small"><Link href={`/portal/messages?id=${d.thread.conversationId}`}>Open the full conversation</Link></p>
              <Act path={`/v1/messages/conversations/${d.thread.conversationId}/messages`} back={url()}><Field label="Message to the people in this conversation" name="body" type="textarea" rows={3} required /><Btn>Send message</Btn></Act>
            </>) : <ApiNotice error={messages} /> : <p className="muted" data-testid="inbox-private">You are not in this conversation, so its messages stay private to the people in it. The team notes below are yours to read.</p>}
            <div className="panel" data-testid="inbox-notes"><h3>Team notes</h3>
              <p className="small muted">Only people on your CRM team who can work this contact see these. They are never sent to the conversation or to anyone outside your team.</p>
              {d.notes.length ? d.notes.map(n => <div className="row" key={n.id} style={{ display: 'block' }}><p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', margin: 0 }}>{n.body ?? 'This note could not be read.'}</p><div className="small muted">{n.authorId === userId ? 'You' : 'Your team'} · {dateParts(n.createdAt).long} {dateParts(n.createdAt).time}</div></div>) : <p className="muted">No team notes yet.</p>}
              <div className="btns">{notePage > 0 ? <Link href={url({ notePage: String(Math.max(0, notePage - 50)) })}>Newer notes</Link> : null}{d.hasMore ? <Link href={url({ notePage: String(notePage + 50) })}>Older notes</Link> : null}</div>
              {d.thread.canEdit && d.thread.status !== 'archived' ? <Act path={`${b}/${d.thread.id}/notes`} back={url({ notePage: null })}><input type="hidden" name="requestKey" value={randomUUID()} /><Field label="Team note" name="body" type="textarea" rows={4} required /><Btn>Save team note</Btn></Act>
                : d.thread.status === 'archived' ? <p className="small muted">This conversation is archived. Set the status back to Open to add notes.</p> : null}
            </div>
          </>) : <p className="muted">Choose a linked conversation to see its team notes.</p>}
        </section>
      </div>
    </>
  );
}
