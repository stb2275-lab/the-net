import { api } from '@/lib/api';
import { portalContext, directory, type SP } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick, Flash, Tag } from '@/components/portal/Kit';

export default async function Messages({ searchParams }: { searchParams: Promise<Awaited<SP> & { biz?: string; office?: string }> }) {
  const sp = await searchParams;
  const { me, biz } = await portalContext('/portal/messages');
  const [list, dir0, inbox] = await Promise.all([api<{ conversations: any[] }>('/v1/messages/conversations'), directory(biz?.id), api<{ messages: any[] }>('/v1/admin-messages/inbox')]);
  // Click test P2-W05: a link from Collaborations names the partner business, which may not be among the first 50 in the picker.
  const want = typeof sp.biz === 'string' && /^[0-9a-f-]{36}$/i.test(sp.biz) && !dir0.some(([id]) => id === sp.biz) ? await api<{ business: { id: string; name: string } }>(`/v1/businesses/${sp.biz}`) : null;
  const dir = want?.ok ? [[want.data.business.id, want.data.business.name] as [string, string], ...dir0] : dir0;
  const office = sp.office ? await api<{ message: any; replies: any[] }>(`/v1/admin-messages/inbox/${sp.office}`) : null;
  const id = sp.office ? undefined : sp.id ?? (list.ok ? list.data.conversations[0]?.id : undefined);
  const conv = list.ok ? list.data.conversations.find(c => c.id === id) : null;
  const msgs = id ? await api<{ messages: any[] }>(`/v1/messages/conversations/${id}/messages?limit=100`) : null;
  const back = `/portal/messages${id ? `?id=${id}` : ''}`;
  const name = (c: any) => c.title || c.members.map((m: any) => m.name).join(', ') || 'Conversation';
  return (
    <>
      <Title sub="Private conversations between members. Messages are encrypted when stored on the server.">Messages</Title>
      <Flash sp={sp} />
      <div className="grid cols-1-2">
        <div>
          {inbox.ok && inbox.data.messages.length ? <div className="panel"><h2>From THE NET office</h2>{inbox.data.messages.map(m => (
            <div key={m.id} className="row"><a href={`/portal/messages?office=${m.id}`}><b>{m.subject}</b><div className="small muted">{dateParts(m.lastReplyAt ?? m.sentAt).long}</div></a>{m.unread ? <Tag gold>New</Tag> : null}</div>
          ))}</div> : null}
          <div className="panel"><h2>Conversations</h2>
            {!list.ok ? <ApiNotice error={list} /> : list.data.conversations.length ? list.data.conversations.map(c => (
              <div key={c.id} className="row"><a href={`/portal/messages?id=${c.id}`}><b>{name(c)}</b></a>{c.unread ? <Tag gold>{c.unread} new</Tag> : null}</div>
            )) : <p className="muted">No conversations yet.</p>}
          </div>
          <Act path="/v1/network/message-business" back="/portal/messages" next="/portal/messages?id={id}" className="panel"><h2>Message a member business</h2>
            <Pick label="Business" name="businessId" options={dir} required defaultValue={sp.biz} /><Btn>Open conversation</Btn>
          </Act>
        </div>
        <div className="panel">
          {office ? (!office.ok ? <ApiNotice error={office} /> : <>
            <div className="eyebrow">From THE NET office · {dateParts(office.data.message.sentAt).long}</div>
            <h2>{office.data.message.subject}</h2>
            <p style={{ whiteSpace: 'pre-wrap' }}>{office.data.message.body}</p>
            {office.data.replies.length ? <div className="chat">{office.data.replies.map(r => (
              <div key={r.id} className={`bubble ${r.fromMe ? 'user' : 'assistant'}`}>{r.body}<div className="small" style={{ opacity: .7, marginTop: 4 }}>{r.fromMe ? 'You' : 'THE NET office'} · {dateParts(r.createdAt).long} {dateParts(r.createdAt).time}</div></div>
            ))}</div> : null}
            <Act path={`/v1/admin-messages/inbox/${sp.office}/reply`} back={`/portal/messages?office=${sp.office}`}><Field label="Reply to the office" name="body" type="textarea" required rows={3} /><Btn>Send reply</Btn></Act>
            <Act path={`/v1/admin-messages/inbox/${sp.office}/archive`} back="/portal/messages" inline><input type="hidden" name="archived:b" value="true" /><Btn kind="line">Archive</Btn></Act>
          </>) : conv && msgs ? (<>
            <h2>{name(conv)}</h2>
            {biz && ['owner', 'manager', 'sales_rep'].includes(biz.role) ? <p className="small"><a href={`/portal/crm?tab=inbox&conversation=${conv.id}`} data-testid="link-to-crm">Link this conversation to a CRM contact and keep team notes</a></p> : null}
            {!msgs.ok ? <ApiNotice error={msgs} /> : <div className="chat">{msgs.data.messages.map(m => (
              <div key={m.id} className={`bubble ${m.senderId === me.user.id ? 'user' : 'assistant'}`}>{m.body ?? 'Message removed'}<div className="small" style={{ opacity: .7, marginTop: 4 }}>{dateParts(m.createdAt).long} {dateParts(m.createdAt).time}</div></div>
            ))}</div>}
            <Act path={`/v1/messages/conversations/${conv.id}/messages`} back={back}><Field label="Message" name="body" type="textarea" required rows={3} /><Btn>Send</Btn></Act>
          </>) : <p className="muted">Choose a conversation or start one with a member business.</p>}
        </div>
      </div>
    </>
  );
}
