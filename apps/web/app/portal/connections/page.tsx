// RR-208 (V30 0044 port): invite another member business to work with you on something, with the role you want them to play and a
// deadline. They accept, decline or suggest changes. Either business can end it.
import { api } from '@/lib/api';
import { portalContext, directory, type SP } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { Empty, ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Hidden, Pick, Tag, Flash } from '@/components/portal/Kit';

type C = { id: string; status: string; purpose: string; role: string; deadline: string; revision: number; myProposal: boolean; outgoing: boolean; partnerId: string; partnerName: string; completedAt: string | null; outcome: string | null; completedByMe: boolean };
const STATUS: Record<string, string> = { pending: 'Waiting for an answer', accepted: 'Working together', declined: 'Declined', revoked: 'Ended', completed: 'Done' };
const when = (d: string) => { const p = dateParts(d, 'America/Chicago'); return `${p.long}, ${p.time} Central`; };

export default async function Connections({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams; const ex = sp as { to?: string; pq?: string };
  const { biz } = await portalContext('/portal/connections');
  const back = '/portal/connections';
  if (!biz || !['owner', 'manager'].includes(biz.role)) return <><Title>Collaborations</Title><Empty title="Business manager access needed">Owners and managers of a member business can invite other members to collaborate.</Empty></>;
  const path = `/v1/connections/${biz.id}`;
  const pq = typeof ex.pq === 'string' ? ex.pq.slice(0, 120) : '';
  const [r, members] = await Promise.all([api<{ connections: C[]; completed: number }>(path),
    pq ? api<{ businesses: { id: string; name: string }[] }>(`/v1/businesses?limit=50&q=${encodeURIComponent(pq)}`).then(x => (x.ok ? x.data.businesses.filter(b => b.id !== biz.id).map(b => [b.id, b.name] as [string, string]) : [])) : directory(biz.id)]);
  const open = r.ok ? r.data.connections.filter(c => ['pending', 'accepted'].includes(c.status)) : [];
  const closed = r.ok ? r.data.connections.filter(c => !['pending', 'accepted'].includes(c.status)) : [];
  const card = (c: C) => (
    <article key={c.id} className="panel" data-testid="connection">
      <div className="row"><h3>{c.partnerName}</h3><Tag gold={c.status === 'accepted' || c.status === 'completed'}>{STATUS[c.status] ?? c.status}</Tag></div>
      <p>{c.purpose}</p>
      <p className="small">{c.outgoing ? 'Role you asked them to play' : 'Role they asked you to play'}: <b>{c.role}</b></p>
      <p className="small muted">Deadline: {when(c.deadline)}</p>
      {c.status === 'pending' && !c.myProposal ? <>
        <div className="btns">
          <Act path={`${path}/${c.id}`} back={back} inline ok="collabAccepted"><Hidden name="revision:n" value={c.revision} /><Hidden name="action" value="accept" /><Btn>Accept</Btn></Act>
          <Act path={`${path}/${c.id}`} back={back} inline><Hidden name="revision:n" value={c.revision} /><Hidden name="action" value="decline" /><Btn kind="line">Decline</Btn></Act>
        </div>
        <details data-testid="connection-counter"><summary>Suggest changes</summary>
          <Act path={`${path}/${c.id}`} back={back} ok="collabCountered"><Hidden name="revision:n" value={c.revision} /><Hidden name="action" value="counter" />
            <Field label="What the work is" name="purpose" type="textarea" required defaultValue={c.purpose} /><Field label="Role" name="role" required defaultValue={c.role} />
            <Field label="New deadline (Central)" name="deadline:dt" type="datetime-local" required /><Btn>Send my changes</Btn></Act>
        </details></> : null}
      {c.status === 'pending' && c.myProposal ? <p className="small muted">Waiting for {c.partnerName} to answer.</p> : null}
      {c.status === 'accepted' ? <p className="small" data-testid="connection-next">Next, <a href={`/portal/messages?biz=${c.partnerId}`}>message {c.partnerName}</a> or <a href="/portal/rooms">open a collaboration room</a> to plan it together.</p> : null}
      {c.status === 'completed' && c.completedAt ? <p className="small" data-testid="connection-done">{c.completedByMe ? 'You marked it done' : `${c.partnerName} marked it done`} on {dateParts(c.completedAt, 'America/Chicago').long}.{c.outcome ? ` What came of it: ${c.outcome}` : ''}</p> : null}
      {c.status === 'accepted' ? <details data-testid="connection-complete"><summary>Mark this collaboration done</summary>
        <Act path={`${path}/${c.id}`} back={back} ok="collabCompleted"><Hidden name="revision:n" value={c.revision} /><Hidden name="action" value="complete" />
          <Field label="What came of it (optional)" name="outcome" /><Btn>Mark done</Btn></Act></details> : null}
      {c.status === 'accepted' || (c.status === 'pending' && c.myProposal) ? <Act path={`${path}/${c.id}`} back={back}><Hidden name="revision:n" value={c.revision} /><Hidden name="action" value="revoke" /><Btn kind="quiet">{c.status === 'accepted' ? 'End this collaboration' : 'Withdraw'}</Btn></Act> : null}
    </article>);
  return (
    <>
      <Title sub="Ask another member business to work with you on something: a joint workshop, a shared offer, a project. Say what the work is, the role you want them to play and a deadline. They can accept, decline or suggest changes.">Collaborations</Title>
      <Flash sp={sp} />
      {r.ok ? <p data-testid="collab-completed-count"><b>{r.data.completed}</b> {r.data.completed === 1 ? 'collaboration' : 'collaborations'} done with other members.</p> : null}
      <div className="grid g2">
        <div>
          <h2>Open</h2>
          {!r.ok ? <ApiNotice error={r} /> : open.length ? open.map(card) : <p className="muted">No open invitations yet.</p>}
          {closed.length ? <><h2>Closed</h2>{closed.slice(0, 20).map(card)}</> : null}
        </div>
        <div>
          <form className="panel" action="/portal/connections"><Field label="Find a member business" name="pq" defaultValue={pq} /><Btn kind="line">Search</Btn></form>
          <Act path={path} back={back} className="panel" ok="collabSent"><div data-testid="connection-invite">
            <h2>Invite a member to collaborate</h2>
            <Pick label="Member business" name="recipientId" options={members} defaultValue={typeof ex.to === 'string' ? ex.to : undefined} required />
            <Field label="What the work is" name="purpose" type="textarea" required />
            <Field label="Role you want them to play" name="role" required />
            <Field label="Deadline (Central)" name="deadline:dt" type="datetime-local" required />
            <Btn>Send invitation</Btn>
            <p className="small muted">Only your two businesses see this. Their owners and managers get a notice. Either business can end it later.</p>
          </div></Act>
        </div>
      </div>
    </>
  );
}
