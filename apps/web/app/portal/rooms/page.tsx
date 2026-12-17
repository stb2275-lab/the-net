import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick, Check, Flash, Tag, human } from '@/components/portal/Kit';

type Inv = { id: string; roomId: string; roomName: string; business: { id: string; name: string }; from: { name: string; business: string | null }; note: string | null; status: string };

export default async function Rooms({ searchParams }: { searchParams: SP }) {
  const sp = (await searchParams) as Awaited<SP> & { invite?: string };
  const { biz } = await portalContext('/portal/rooms');
  const back = `/portal/rooms${sp.id ? `?id=${sp.id}` : ''}`;
  if (sp.id) {
    const r = await api<{ room: any; members: any[]; posts: any[] }>(`/v1/spotlight/rooms/${sp.id}`);
    return (<><Title sub="Room posts are encrypted when stored and visible only to room members.">Collaboration room</Title><Flash sp={sp} />
      {!r.ok ? <ApiNotice error={r} /> : (<div className="grid cols-2-1">
        <div className="panel"><h2>{r.data.room.name}</h2>{r.data.room.description ? <p className="muted">{r.data.room.description}</p> : null}
          <div className="chat">{r.data.posts.map(p => <div key={p.id} className="bubble assistant"><b className="small">{p.author}</b><br />{p.body}<div className="small muted">{dateParts(p.createdAt).long}</div></div>)}</div>
          <Act path={`/v1/spotlight/rooms/${sp.id}/posts`} back={back}><Field label="Post to the room" name="body" type="textarea" required rows={3} /><Btn>Post</Btn></Act></div>
        <div className="panel"><h2>Members</h2>{r.data.members.map((m, i) => <div key={i} className="row"><div><b>{m.name}</b><div className="small muted">{m.business}</div></div><span className="small muted">{human(m.role)}</span></div>)}
          <Act path={`/v1/spotlight/rooms/${sp.id}/join`} back="/portal/rooms"><input type="hidden" name="leave:b" value="true" /><Btn kind="quiet">Leave room</Btn></Act></div>
      </div>)}</>);
  }
  const [rooms, pairs, invs] = await Promise.all([api<{ rooms: any[] }>('/v1/spotlight/rooms'), biz ? api<{ pairings: any[] }>(`/v1/spotlight/pairings?businessId=${biz.id}`) : null,
    api<{ received: Inv[]; sent: Inv[] }>('/v1/spotlight/room-invites')]);
  const invited = sp.invite && /^[0-9a-f-]{36}$/.test(sp.invite) ? await api<{ business: { name: string } }>(`/v1/businesses/${sp.invite}`) : null;
  const pending = invs.ok ? invs.data.received.filter(x => x.status === 'pending') : [];
  const hosted = rooms.ok ? rooms.data.rooms.filter(r => r.host) : [];
  return (
    <>
      <Title sub="Industry rooms and project rooms for members working together, plus your monthly pairings.">Collaboration Rooms</Title>
      <Flash sp={sp} />
      {invited ? (!invited.ok ? <ApiNotice error={invited} /> : <div className="panel" data-testid="room-invite-panel"><h2>Invite {invited.data.business.name} to collaborate</h2>
        <p className="small muted">They get a notice and join the room when someone on their team accepts.</p>
        {hosted.length ? <Act path="/v1/spotlight/rooms/{room}/invites" back={`/portal/rooms?invite=${sp.invite}`} next="/portal/rooms?tab=invites">
          <input type="hidden" name="businessId" value={sp.invite} />{biz ? <input type="hidden" name="fromBusinessId" value={biz.id} /> : null}
          <Pick label="Room you opened" name="room" options={hosted.map(r => [r.id, r.name] as [string, string])} required />
          <Field label="Note (optional)" name="note" /><Btn>Send invitation</Btn></Act> : null}
        <Act path="/v1/spotlight/rooms" back={`/portal/rooms?invite=${sp.invite}`} next="/portal/rooms?id={id}" bools={['openToJoin']}>
          <h3>{hosted.length ? 'Or open a new project room for this' : 'Open a project room for this'}</h3>
          <input type="hidden" name="kind" value="project" /><input type="hidden" name="inviteBusinessId" value={sp.invite} />{biz ? <input type="hidden" name="businessId" value={biz.id} /> : null}
          <Field label="Room name" name="name" required /><Field label="Purpose" name="description" type="textarea" rows={2} /><input type="hidden" name="openToJoin:b" value="false" />
          <Btn kind="line">Open room and invite</Btn></Act>
      </div>) : null}
      <div className="panel" data-testid="room-invites"><h2>Invitations</h2>
        {!invs.ok ? <ApiNotice error={invs} /> : pending.length ? pending.map(x => (
          <div key={x.id} className="row" data-testid="room-invite"><div><b>{x.roomName}</b><div className="small muted">From {x.from.business ?? x.from.name} to {x.business.name}{x.note ? ` · ${x.note}` : ''}</div></div>
            <span><Act path={`/v1/spotlight/room-invites/${x.id}`} back="/portal/rooms?tab=invites" next={`/portal/rooms?id=${x.roomId}`} inline><input type="hidden" name="accept:b" value="true" /><Btn>Accept</Btn></Act>{' '}
              <Act path={`/v1/spotlight/room-invites/${x.id}`} back="/portal/rooms?tab=invites" inline><input type="hidden" name="accept:b" value="false" /><Btn kind="quiet">Decline</Btn></Act></span></div>
        )) : <p className="muted small">No invitations waiting.</p>}
        {invs.ok && invs.data.sent.length ? <details><summary className="small">Invitations I sent</summary>{invs.data.sent.map(x => <div key={x.id} className="row small" data-testid="room-invite-sent"><span>{x.business.name} · {x.roomName}</span><Tag>{human(x.status)}</Tag></div>)}</details> : null}
      </div>
      <div className="grid g2">
        <div className="panel"><h2>Rooms</h2>{!rooms.ok ? <ApiNotice error={rooms} /> : rooms.data.rooms.length ? rooms.data.rooms.map(r => (
          <div key={r.id} className="row"><div><a href={`/portal/rooms?id=${r.id}`}><b>{r.name}</b></a> <Tag>{human(r.kind)}</Tag><div className="small muted">{r.industry ?? ''} {r.members} members</div></div>
            {!r.joined && r.openToJoin ? <Act path={`/v1/spotlight/rooms/${r.id}/join`} back="/portal/rooms">{biz ? <input type="hidden" name="businessId" value={biz.id} /> : null}<Btn kind="line">Join</Btn></Act> : r.joined ? <Tag gold>Joined</Tag> : null}</div>
        )) : <p className="muted">No rooms yet.</p>}</div>
        <div>
          <Act path="/v1/spotlight/rooms" back="/portal/rooms" className="panel" bools={['openToJoin']}><h2>Open a room</h2>
            <Field label="Name" name="name" required /><Pick label="Type" name="kind" options={[['project', 'Project'], ['industry', 'Industry']]} required />
            <Field label="Purpose" name="description" type="textarea" rows={3} /><Check name="openToJoin:b" label="Any member can join" />
            {biz ? <input type="hidden" name="businessId" value={biz.id} /> : null}<Btn>Open room</Btn></Act>
          <div className="panel"><h2>Monthly pairings</h2>{!pairs ? <p className="muted">Pairings are made between member businesses.</p> : !pairs.ok ? <ApiNotice error={pairs} /> : pairs.data.pairings.length ? pairs.data.pairings.map((p: any) => (
            <div key={p.id} className="row"><div><b>{p.partner?.name ?? p.with ?? 'Partner'}</b><div className="small muted">{p.month}</div></div>{p.roomId ? <a href={`/portal/rooms?id=${p.roomId}`}>Open room</a> : null}</div>
          )) : <p className="muted">No pairing yet this month.</p>}</div>
        </div>
      </div>
    </>
  );
}
