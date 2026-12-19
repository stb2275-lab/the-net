import Link from 'next/link';
import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Flash, Tag, human } from '@/components/portal/Kit';

type Note = { id: string; lane: string; body: string; color: string; linkUrl: string | null; author: string; mine: boolean;converted:boolean;followup:{id:string;status:string;dueAt:string|null;lead:string|null}|null };
const LANE_LABEL: Record<string, string> = { ideas: 'Ideas', doing: 'In progress', done: 'Done', questions: 'Questions', decisions: 'Decisions',offers:'Offers',needs:'Needs' };
const COLORS: [string, string][] = [['ivory', 'Ivory'], ['gold', 'Gold'], ['emerald', 'Emerald'], ['rose', 'Rose'], ['slate', 'Slate']];

export default async function Whiteboard({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/whiteboard');
  if (sp.id) return <Board id={sp.id} sp={sp} />;
  const [mine, rooms] = await Promise.all([
    biz ? api<{ boards: any[] }>(`/v1/ecosystem/whiteboards?businessId=${biz.id}`) : Promise.resolve(null),
    api<{ rooms: { id: string; name: string; member?: boolean; joined?: boolean }[] }>('/v1/spotlight/rooms'),
  ]);
  const all = await api<{ boards: any[] }>('/v1/ecosystem/whiteboards');
  const roomBoards = all.ok ? all.data.boards.filter(b => b.roomId) : [];
  const roomOpts = rooms.ok ? rooms.data.rooms.filter(r => r.joined).map(r => [r.id, r.name] as [string, string]) : [];
  return (
    <>
      <Title sub="Plan together on a shared board. Business boards are private to your team; room boards are shared with the members of that collaboration room. Room boards are also inside each room.">Whiteboard</Title>
      <Flash sp={sp} />
      <div className="grid g2">
        <div className="panel"><h2>{biz ? `${biz.name} boards` : 'Business boards'}</h2>
          {!mine ? <p className="muted">Add your business to create team boards.</p> : !mine.ok ? <ApiNotice error={mine} /> : mine.data.boards.length ? mine.data.boards.map(b => (
            <div key={b.id} className="row"><div><Link href={`/portal/whiteboard?id=${b.id}`}><b>{b.title}</b></Link><div className="small muted">{b.notes} notes · updated {dateParts(b.updatedAt).long}</div></div></div>
          )) : <p className="muted">No boards yet.</p>}
          {biz ? <Act path="/v1/ecosystem/whiteboards" back="/portal/whiteboard" next="/portal/whiteboard?id={id}"><input type="hidden" name="businessId" value={biz.id} />
            <div className="search"><input name="title" required placeholder="New board title" aria-label="New board title" /><Btn>Create</Btn></div></Act> : null}
        </div>
        <div className="panel"><h2>Collaboration room boards</h2>
          {roomBoards.length ? roomBoards.map(b => <div key={b.id} className="row"><div><Link href={`/portal/whiteboard?id=${b.id}`}><b>{b.title}</b></Link><div className="small muted">{b.roomName} · {b.notes} notes</div></div></div>) : <p className="muted">No room boards yet.</p>}
          {roomOpts.length ? <Act path="/v1/ecosystem/whiteboards" back="/portal/whiteboard" next="/portal/whiteboard?id={id}">
            <div className="grid g2"><Pick label="Room" name="roomId" options={roomOpts} required /><Field label="Board title" name="title" required /></div><Btn kind="line">Create room board</Btn></Act>
            : <p className="small muted">Join a <Link href="/portal/rooms">collaboration room</Link> to start a shared board.</p>}
        </div>
      </div>
    </>
  );
}

async function Board({ id, sp }: { id: string; sp: { err?: string; ok?: string;q?:string } }) {
  const r = await api<{ board: { id: string; title: string; archived: boolean;businessId:string|null;eventId:string|null;canConvert:boolean;canArchive:boolean }; lanes: string[]; notes: Note[] }>(`/v1/ecosystem/whiteboards/${id}`);
  if (!r.ok) return <><Title>Whiteboard</Title><ApiNotice error={r} /></>;
  const back = `/portal/whiteboard?id=${id}`;
  const { board, lanes, notes } = r.data;
  const options=board.canConvert&&!board.archived?await api<{team:{id:string;name:string}[];contacts:{id:string;name:string}[]}>(`/v1/ecosystem/whiteboards/${id}/followup-options?q=${encodeURIComponent((sp.q??'').slice(0,100))}`):null;
  return (
    <>
      <Title sub="Add notes, move them across the board as work moves, and record decisions.">{board.title}</Title>
      <Flash sp={sp} />
      <p className="small"><Link href="/portal/whiteboard">All boards</Link>{board.eventId&&<> · <Link href={'/portal/events?id='+board.eventId}>Original event</Link></>}</p>
      {board.canArchive&&!board.archived&&<Act path={`/v1/ecosystem/whiteboards/${id}/archive`} back={back}><Btn kind="line">Archive board and close contributions</Btn></Act>}
      {board.archived&&<p className="panel">This board is archived. Existing CRM follow-ups remain available.</p>}
      {options?.ok&&<form className="panel" action="/portal/whiteboard"><input type="hidden" name="id" value={id}/><Field label="Find CRM contact for follow-up (optional)" name="q" defaultValue={sp.q}/><Btn kind="line">Search contacts</Btn></form>}
      {!board.archived&&<Act path={`/v1/ecosystem/whiteboards/${id}/notes`} back={back} className="panel">
        <div className="grid g4"><Field label="Note" name="body" required /><Pick label="Column" name="lane" required options={lanes.map(l => [l, LANE_LABEL[l] ?? human(l)] as [string, string])} />
          <Pick label="Color" name="color" required options={COLORS} /><Field label="Link (https, optional)" name="linkUrl" type="url" /></div><Btn>Add note</Btn></Act>}
      <div className="board">{lanes.map(l => (
        <section key={l} className="lane" aria-label={LANE_LABEL[l]}><h3>{LANE_LABEL[l]} <Tag>{notes.filter(n => n.lane === l).length}</Tag></h3>
          {notes.filter(n => n.lane === l).map(n => (
            <article key={n.id} className={`sticky ${n.color}`}><p>{n.body}</p>{n.linkUrl ? <a className="small" href={n.linkUrl} target="_blank" rel="noopener noreferrer">Open link</a> : null}
              <div className="small muted">{n.author}</div>
              {n.followup?<div className="small" data-testid="note-followup-status"><b>CRM follow-up: {human(n.followup.status)}</b><p>Lead: {n.followup.lead??'Assigned team member'} · Due {n.followup.dueAt?dateParts(n.followup.dueAt,'America/Chicago').long+' '+dateParts(n.followup.dueAt,'America/Chicago').time:'Not scheduled'}</p>{n.followup.status==='open'&&board.businessId&&<Act path={`/v1/crm/${board.businessId}/tasks/${n.followup.id}`} method="PATCH" back={back}><input type="hidden" name="status" value="done"/><Btn kind="line">Complete follow-up</Btn></Act>}</div>:n.converted?<p className="small muted">Follow-up linked to the private CRM.</p>:null}
              {options?.ok&&!n.converted&&<details data-testid="note-followup"><summary>Assign CRM follow-up</summary><Act path={`/v1/ecosystem/whiteboards/notes/${n.id}/followup`} back={back}><Field label="Follow-up title" name="title" defaultValue={n.body.slice(0,300)} required/><Pick label="Responsible lead" name="assignedTo" options={options.data.team.map(p=>[p.id,p.name])} required/><Field label="Due date and time (Central)" name="dueAt:dt" type="datetime-local" required/><Pick label="CRM contact (optional)" name="contactId" options={options.data.contacts.map(p=>[p.id,p.name])}/><Btn>Assign follow-up</Btn></Act></details>}
              {!board.archived&&!n.converted&&<div className="sticky-acts">
                <Act path={`/v1/ecosystem/whiteboards/notes/${n.id}`} back={back} inline><select name="lane" defaultValue={n.lane} aria-label="Move to">{lanes.map(x => <option key={x} value={x}>{LANE_LABEL[x]}</option>)}</select><button className="btn btn-quiet">Move</button></Act>
                {n.mine&&!n.converted ? <Act path={`/v1/ecosystem/whiteboards/notes/${n.id}`} back={back} inline><input type="hidden" name="remove:b" value="true" /><button className="btn btn-quiet">Remove</button></Act> : null}
              </div>}</article>))}
        </section>))}</div>
    </>
  );
}
