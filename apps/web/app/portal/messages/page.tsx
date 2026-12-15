import { api } from '@/lib/api';
import { portalContext, directory, type SP } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick, Flash, Tag } from '@/components/portal/Kit';

export default async function Messages({ searchParams }: { searchParams: Promise<Awaited<SP> & { biz?: string }> }) {
  const sp = await searchParams;
  const { me, biz } = await portalContext('/portal/messages');
  const [list, dir] = await Promise.all([api<{ conversations: any[] }>('/v1/messages/conversations'), directory(biz?.id)]);
  const id = sp.id ?? (list.ok ? list.data.conversations[0]?.id : undefined);
  const conv = list.ok ? list.data.conversations.find(c => c.id === id) : null;
  const msgs = id ? await api<{ messages: any[] }>(`/v1/messages/conversations/${id}/messages?limit=100`) : null;
  const back = `/portal/messages${id ? `?id=${id}` : ''}`;
  const name = (c: any) => c.title || c.members.map((m: any) => m.name).join(', ') || 'Conversation';
  return (
    <>
      <Title sub="Private conversations between members. Messages are encrypted when stored on the server.">Messages</Title>
      <Flash sp={sp} />
      <div className="grid" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,2fr)' }}>
        <div>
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
          {conv && msgs ? (<>
            <h2>{name(conv)}</h2>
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
