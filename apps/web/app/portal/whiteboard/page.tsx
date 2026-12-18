import Link from 'next/link';
import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Flash, Tag, human } from '@/components/portal/Kit';

type Note = { id: string; lane: string; body: string; color: string; linkUrl: string | null; author: string; mine: boolean };
const LANE_LABEL: Record<string, string> = { ideas: 'Ideas', doing: 'In progress', done: 'Done', questions: 'Questions', decisions: 'Decisions' };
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

async function Board({ id, sp }: { id: string; sp: { err?: string; ok?: string } }) {
  const r = await api<{ board: { id: string; title: string; archived: boolean }; lanes: string[]; notes: Note[] }>(`/v1/ecosystem/whiteboards/${id}`);
  if (!r.ok) return <><Title>Whiteboard</Title><ApiNotice error={r} /></>;
  const back = `/portal/whiteboard?id=${id}`;
  const { board, lanes, notes } = r.data;
  return (
    <>
      <Title sub="Add notes, move them across the board as work moves, and record decisions.">{board.title}</Title>
      <Flash sp={sp} />
      <p className="small"><Link href="/portal/whiteboard">All boards</Link></p>
      <Act path={`/v1/ecosystem/whiteboards/${id}/notes`} back={back} className="panel">
        <div className="grid g4"><Field label="Note" name="body" required /><Pick label="Column" name="lane" required options={lanes.map(l => [l, LANE_LABEL[l] ?? human(l)] as [string, string])} />
          <Pick label="Color" name="color" required options={COLORS} /><Field label="Link (https, optional)" name="linkUrl" type="url" /></div><Btn>Add note</Btn></Act>
      <div className="board">{lanes.map(l => (
        <section key={l} className="lane" aria-label={LANE_LABEL[l]}><h3>{LANE_LABEL[l]} <Tag>{notes.filter(n => n.lane === l).length}</Tag></h3>
          {notes.filter(n => n.lane === l).map(n => (
            <article key={n.id} className={`sticky ${n.color}`}><p>{n.body}</p>{n.linkUrl ? <a className="small" href={n.linkUrl} target="_blank" rel="noopener noreferrer">Open link</a> : null}
              <div className="small muted">{n.author}</div>
              <div className="sticky-acts">
                <Act path={`/v1/ecosystem/whiteboards/notes/${n.id}`} back={back} inline><select name="lane" defaultValue={n.lane} aria-label="Move to">{lanes.map(x => <option key={x} value={x}>{LANE_LABEL[x]}</option>)}</select><button className="btn btn-quiet">Move</button></Act>
                {n.mine ? <Act path={`/v1/ecosystem/whiteboards/notes/${n.id}`} back={back} inline><input type="hidden" name="remove:b" value="true" /><button className="btn btn-quiet">Remove</button></Act> : null}
              </div></article>))}
        </section>))}</div>
    </>
  );
}
