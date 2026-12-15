import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick, Check, Flash, Tag, human } from '@/components/portal/Kit';

export default async function Rooms({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/rooms');
  const back = `/portal/rooms${sp.id ? `?id=${sp.id}` : ''}`;
  if (sp.id) {
    const r = await api<{ room: any; members: any[]; posts: any[] }>(`/v1/spotlight/rooms/${sp.id}`);
    return (<><Title sub="Room posts are encrypted when stored and visible only to room members.">Collaboration room</Title><Flash sp={sp} />
      {!r.ok ? <ApiNotice error={r} /> : (<div className="grid" style={{ gridTemplateColumns: 'minmax(0,2fr) minmax(0,1fr)' }}>
        <div className="panel"><h2>{r.data.room.name}</h2>{r.data.room.description ? <p className="muted">{r.data.room.description}</p> : null}
          <div className="chat">{r.data.posts.map(p => <div key={p.id} className="bubble assistant"><b className="small">{p.author}</b><br />{p.body}<div className="small muted">{dateParts(p.createdAt).long}</div></div>)}</div>
          <Act path={`/v1/spotlight/rooms/${sp.id}/posts`} back={back}><Field label="Post to the room" name="body" type="textarea" required rows={3} /><Btn>Post</Btn></Act></div>
        <div className="panel"><h2>Members</h2>{r.data.members.map((m, i) => <div key={i} className="row"><div><b>{m.name}</b><div className="small muted">{m.business}</div></div><span className="small muted">{human(m.role)}</span></div>)}
          <Act path={`/v1/spotlight/rooms/${sp.id}/join`} back="/portal/rooms"><input type="hidden" name="leave:b" value="true" /><Btn kind="quiet">Leave room</Btn></Act></div>
      </div>)}</>);
  }
  const [rooms, pairs] = await Promise.all([api<{ rooms: any[] }>('/v1/spotlight/rooms'), biz ? api<{ pairings: any[] }>(`/v1/spotlight/pairings?businessId=${biz.id}`) : null]);
  return (
    <>
      <Title sub="Industry rooms and project rooms for members working together, plus your monthly pairings.">Collaboration Rooms</Title>
      <Flash sp={sp} />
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
