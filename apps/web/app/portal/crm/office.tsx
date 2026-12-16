import { api } from '@/lib/api';
import { dateParts } from '@/lib/format';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick, Tag } from '@/components/portal/Kit';

type Options = { industries: { id: number; name: string }[]; chapters: { id: string; name: string }[]; types: { id: string; name: string }[]; allMembers: number; complimentaryMembers: number };

const audienceLabel = (a: any, o: Options) => {
  switch (a?.kind) {
    case 'all': return 'All members';
    case 'industry': return `Industry: ${o.industries.find(x => x.id === a.industryId)?.name ?? 'industry'}`;
    case 'chapter': return `Chapter: ${o.chapters.find(x => x.id === a.chapterId)?.name ?? 'chapter'}`;
    case 'type': return `Membership type: ${o.types.find(x => x.id === a.planId)?.name ?? 'type'}`;
    case 'complimentary': return 'Complimentary members';
    case 'chosen': return `${a.businessCount} chosen member ${a.businessCount === 1 ? 'business' : 'businesses'}`;
    default: return '';
  }
};

/** Member messages from the office. Shown in the CRM to administrators who hold members.message. No recipient limit. */
export async function OfficeTab({ options, msg }: { options: Options; msg?: string }) {
  const back = '/portal/crm?tab=office';
  if (msg) {
    const d = await api<any>(`/v1/admin-messages/${msg}`);
    if (!d.ok) return <ApiNotice error={d} />;
    const { message: m, recipients, replies } = d.data;
    const threads = new Map<string, any[]>();
    for (const r of replies) threads.set(r.memberUserId, [...(threads.get(r.memberUserId) ?? []), r]);
    const read = recipients.filter((r: any) => r.readAt).length;
    const mback = `/portal/crm?tab=office&msg=${m.id}`;
    return (<>
      <p><a href={back}>All member messages</a></p>
      <div className="panel"><div className="eyebrow">{audienceLabel(m.audience, options)} · {dateParts(m.sentAt).long} {dateParts(m.sentAt).time} · Sent by {m.sentBy}</div>
        <h2>{m.subject}</h2><p style={{ whiteSpace: 'pre-wrap' }}>{m.body}</p>
        <p className="small muted">{m.recipients.toLocaleString('en-US')} recipients · {read.toLocaleString('en-US')} read · {threads.size} replied</p></div>
      <div className="grid g2">
        <div className="panel"><h2>Replies</h2>{threads.size ? [...threads].map(([uid, list]) => {
          const who = recipients.find((r: any) => r.userId === uid);
          return (<div key={uid} style={{ marginBottom: 20 }}><b>{who?.name}</b>{who?.business ? <span className="small muted"> · {who.business}</span> : null}
            <div className="chat">{list.map((r: any) => <div key={r.id} className={`bubble ${r.fromMember ? 'assistant' : 'user'}`}>{r.body}<div className="small" style={{ opacity: .7, marginTop: 4 }}>{r.fromMember ? r.sender : `Office, ${r.sender}`} · {dateParts(r.createdAt).long} {dateParts(r.createdAt).time}</div></div>)}</div>
            <Act path={`/v1/admin-messages/${m.id}/replies`} back={mback}><input type="hidden" name="memberUserId" value={uid} /><Field label={`Reply to ${who?.name ?? 'member'}`} name="body" type="textarea" rows={2} required /><Btn kind="line">Send reply</Btn></Act></div>);
        }) : <p className="muted">No replies yet.</p>}</div>
        <div className="panel"><h2>Recipients</h2>{recipients.map((r: any) => (
          <div key={r.userId} className="row"><div><b>{r.name}</b><div className="small muted">{r.business ?? ''}</div></div>{r.readAt ? <Tag>Read {dateParts(r.readAt).long}</Tag> : <Tag gold>Not read yet</Tag>}</div>
        ))}</div>
      </div>
    </>);
  }
  const [sent, members] = await Promise.all([api<{ messages: any[] }>('/v1/admin-messages?limit=100'), api<{ members: { businessId: string; name: string; city: string | null; complimentary: boolean }[] }>('/v1/admin-messages/members')]);
  const all = members.ok ? members.data.members : [];
  return (<>
    <div className="grid g2">
      <Act path="/v1/admin-messages" back={back} next="/portal/crm?tab=office&msg={id}" className="panel"><h2>New message to members</h2>
        <p className="small muted">Delivered in THE NET only, to every person on each member business you choose. Each one gets an in-app notification and can reply to the office. There is no limit on how many members you message.</p>
        <Pick label="Send to" name="audience.kind" required defaultValue="all" options={[
          ['all', `All members (${options.allMembers.toLocaleString('en-US')} people)`],
          ['industry', 'Members in one industry'], ['chapter', 'Members of one chapter'], ['type', 'Members of one membership type'],
          ['complimentary', `Complimentary members (${options.complimentaryMembers.toLocaleString('en-US')} people)`], ['chosen', 'Members I choose below']]} />
        {options.industries.length ? <Pick label="Industry" name="audience.industryId:n" options={options.industries.map(i => [String(i.id), i.name] as [string, string])} /> : null}
        {options.chapters.length ? <Pick label="Chapter" name="audience.chapterId" options={options.chapters.map(c => [c.id, c.name] as [string, string])} /> : null}
        {options.types.length ? <Pick label="Membership type" name="audience.planId" options={options.types.map(c => [c.id, c.name] as [string, string])} /> : null}
        <Field label="Subject" name="subject" required />
        <Field label="Message" name="body" type="textarea" rows={6} required />
        {all.length ? <fieldset className="fld"><span>Members I choose ({all.length.toLocaleString('en-US')} member businesses)</span>
          <div style={{ maxHeight: 260, overflowY: 'auto', border: '1px solid var(--line, rgba(0,0,0,.12))', borderRadius: 8, padding: 10 }}>
            {all.map(b => <label key={b.businessId} className="check" style={{ fontWeight: 400, letterSpacing: 0 }}><input type="checkbox" name="audience.businessIds:a" value={b.businessId} style={{ width: 'auto' }} /> <span>{b.name}{b.city ? `, ${b.city}` : ''}{b.complimentary ? ' · Complimentary' : ''}</span></label>)}
          </div></fieldset> : null}
        <Btn>Send message</Btn>
      </Act>
      <div className="panel"><h2>Sent messages</h2>{!sent.ok ? <ApiNotice error={sent} /> : sent.data.messages.length ? sent.data.messages.map(m => (
        <div key={m.id} className="row"><div><a href={`/portal/crm?tab=office&msg=${m.id}`}><b>{m.subject}</b></a>
          <div className="small muted">{audienceLabel(m.audience, options)} · {dateParts(m.sentAt).long} · {m.recipients.toLocaleString('en-US')} recipients · {m.read.toLocaleString('en-US')} read · {m.replies} replies</div></div>
          {m.unreadReplies ? <Tag gold>{m.unreadReplies} new {m.unreadReplies === 1 ? 'reply' : 'replies'}</Tag> : null}</div>
      )) : <p className="muted">No messages sent yet.</p>}</div>
    </div>
  </>);
}
