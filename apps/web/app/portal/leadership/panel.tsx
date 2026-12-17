import Link from 'next/link';
import { api } from '@/lib/api';
import { dateParts } from '@/lib/format';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Tag } from '@/components/portal/Kit';

// Leadership portal (Steven, 16 December 2026: "make the CRM has leadership portal login and only them with messaging inside and emails to send to each other").
// Shown on its own page and as the CRM Leadership tab. Mail stays inside THE NET; the email buttons open the leader's own email program.
type Leader = { userId: string; name: string; email: string; roles: string[]; added: boolean };
type Sp = { box?: string; thread?: string; view?: string };

const mailto = (to: string[], cc: string[] = [], subject = '') => {
  const q = new URLSearchParams(); if (cc.length) q.set('cc', cc.join(',')); if (subject) q.set('subject', subject);
  const s = q.toString().replace(/\+/g, '%20');
  return `mailto:${to.map(e => e.replace(/[,?&#%\s]/g, encodeURIComponent)).join(',')}${s ? '?' + s : ''}`;
};

export async function LeadershipPanel({ base, sp }: { base: string; sp: Sp }) {
  const me = await api<{ leader: boolean; canManage: boolean; unread: number }>('/v1/leadership/me');
  if (!me.ok) return <ApiNotice error={me} />;
  if (!me.data.leader) return <Empty title="This portal is for THE NET leadership">Board members, association administrators and leaders the office adds use this portal. Ask the membership office if you should have access.</Empty>;
  const [leaders, who] = await Promise.all([api<{ leaders: Leader[] }>('/v1/leadership/leaders'), api<{ user: { id: string } }>('/v1/auth/me')]);
  const myId = who.ok ? who.data.user.id : null;
  if (!leaders.ok) return <ApiNotice error={leaders} />;
  const sep = base.includes('?') ? '&' : '?';
  const view = sp.thread ? 'thread' : sp.view ?? 'inbox';
  const nav = <nav className="chips" aria-label="Leadership mail">{([['inbox', `Inbox${me.data.unread ? ` (${me.data.unread})` : ''}`], ['sent', 'Sent'], ['archived', 'Archived'], ['write', 'Write'], ['leaders', 'Leaders and email']] as [string, string][])
    .map(([k, l]) => <Link key={k} className="chip" aria-current={(view === k || (view === 'thread' && k === (sp.box ?? 'inbox'))) ? 'true' : undefined} href={`${base}${sep}view=${k}`}>{l}</Link>)}</nav>;
  const others = leaders.data.leaders;

  if (view === 'thread' && sp.thread) {
    const d = await api<any>(`/v1/leadership/mail/threads/${sp.thread}`);
    if (!d.ok) return <>{nav}<ApiNotice error={d} /></>;
    const back = `${base}${sep}thread=${sp.thread}`;
    const last = d.data.messages[d.data.messages.length - 1];
    const emailOf = (id: string) => others.find(l => l.userId === id)?.email;
    const allIds = [...new Set(d.data.messages.flatMap((m: any) => [m.from.userId, ...m.to.map((x: any) => x.userId), ...m.cc.map((x: any) => x.userId)]))] as string[];
    return (<>
      {nav}
      <div className="panel">
        <h2>{d.data.thread.subject}</h2>
        {d.data.messages.map((m: any) => (
          <div key={m.id} className="row" style={{ display: 'block', padding: '14px 0' }}>
            <div className="small muted"><b style={{ color: 'var(--ink)' }}>{m.from.name}</b> · {dateParts(m.at).long} {dateParts(m.at).time}</div>
            <div className="small muted">To {m.to.map((x: any) => x.name).join(', ')}{m.cc.length ? ` · CC ${m.cc.map((x: any) => x.name).join(', ')}` : ''}</div>
            <p style={{ whiteSpace: 'pre-wrap', margin: '8px 0 0' }}>{m.body ?? 'This message could not be opened.'}</p>
          </div>))}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
          <Act path={`/v1/leadership/mail/threads/${sp.thread}/archive`} back={back} inline><input type="hidden" name="archived:b" value={d.data.thread.archived ? 'false' : 'true'} /><Btn kind="line">{d.data.thread.archived ? 'Move back to inbox' : 'Archive'}</Btn></Act>
          <a className="btn btn-line" href={mailto(allIds.map(emailOf).filter(Boolean) as string[], [], `Re: ${d.data.thread.subject}`)}>Email everyone on this thread</a>
        </div>
      </div>
      <Act path={`/v1/leadership/mail/threads/${sp.thread}/reply`} back={back} className="panel" bools={['replyAll']}>
        <h2>Reply</h2>
        <p className="small muted">Reply goes to {last.from.name}. Reply all also includes everyone in To and CC on the last message.</p>
        <Field label="Message" name="body" type="textarea" required rows={5} />
        <label className="chk"><input type="checkbox" name="replyAll:b" defaultChecked /> Reply all</label>
        <Btn>Send reply</Btn>
      </Act>
    </>);
  }

  if (view === 'write') return (<>
    {nav}
    <Act path="/v1/leadership/mail" back={`${base}${sep}view=sent`} className="panel">
      <h2>New leadership mail</h2>
      <Field label="Subject" name="subject" required />
      <div style={{ overflowX: 'auto' }}><table className="table"><thead><tr><th>Leader</th><th>Role</th><th>To</th><th>CC</th></tr></thead>
        <tbody>{others.filter(l => l.userId !== myId).map(l => <tr key={l.userId}><td>{l.name}</td><td className="small">{l.roles.join(', ')}</td>
          <td><input type="checkbox" name="to:a" value={l.userId} aria-label={`To ${l.name}`} /></td><td><input type="checkbox" name="cc:a" value={l.userId} aria-label={`CC ${l.name}`} /></td></tr>)}</tbody></table></div>
      <Field label="Message" name="body" type="textarea" required rows={8} />
      <p className="small muted">Leadership mail stays inside THE NET. Each person you choose gets it in this portal and an in-app notice.</p>
      <Btn>Send</Btn>
    </Act>
  </>);

  if (view === 'leaders') {
    const emails = others.map(l => l.email);
    return (<>
      {nav}
      <div className="panel">
        <h2>Leaders</h2>
        <p className="small muted">Email buttons open your own email program addressed to the leaders below. THE NET does not send these emails.</p>
        <p><a className="btn btn-gold" href={mailto(emails)}>Email all leaders</a></p>
        {others.map(l => <div key={l.userId} className="row"><div><b>{l.name}</b><div className="small muted">{l.roles.join(' · ')} · {l.email}</div></div>
          <span style={{ whiteSpace: 'nowrap' }}><a className="btn btn-line" href={mailto([l.email])}>Email</a>{' '}
            {me.data.canManage && l.added ? <Act path={`/v1/leadership/leaders/${l.userId}`} method="DELETE" back={`${base}${sep}view=leaders`} inline><Btn kind="quiet">Remove</Btn></Act> : null}</span></div>)}
      </div>
      {me.data.canManage ? <Act path="/v1/leadership/leaders" back={`${base}${sep}view=leaders`} className="panel">
        <h2>Add a leader</h2>
        <p className="small muted">Board members and administrators are leaders automatically. Add anyone else who has a THE NET account, such as a chapter chair or committee lead.</p>
        <div className="grid g2"><Field label="Email on their THE NET account" name="email" type="email" required /><Field label="Title" name="title" required /></div>
        <Btn>Add leader</Btn>
      </Act> : null}
    </>);
  }

  const box = ['inbox', 'sent', 'archived'].includes(view) ? view : 'inbox';
  const list = await api<{ threads: any[] }>(`/v1/leadership/mail?box=${box}`);
  return (<>
    {nav}
    <div className="panel">
      {!list.ok ? <ApiNotice error={list} /> : list.data.threads.length ? list.data.threads.map(th => (
        <Link key={th.id} href={`${base}${sep}thread=${th.id}&box=${box}`} className="row" style={{ textDecoration: 'none', color: 'inherit' }}>
          <div><b>{th.subject}</b><div className="small muted">{th.lastFrom ?? ''} · {th.messages} {th.messages === 1 ? 'message' : 'messages'}</div></div>
          <span className="small muted">{th.unread ? <Tag gold>New</Tag> : null} {dateParts(th.lastMessageAt).long}</span></Link>
      )) : <Empty title={box === 'inbox' ? 'No leadership mail yet' : box === 'sent' ? 'You have not sent leadership mail yet' : 'Nothing archived'}>{box === 'inbox' ? 'Mail from other leaders shows here.' : ''}</Empty>}
    </div>
  </>);
}
