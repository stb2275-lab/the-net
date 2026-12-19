import Link from 'next/link';
import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick, Check, Flash, Tag, human } from '@/components/portal/Kit';

type Meeting = { id: string; title: string; startsAt: string; when: string; durationMin: number; place: string | null; videoUrl: string | null; agenda: string | null; status: string; past: boolean;
  scheduledBy: string; myAnswer: string; going: number; notGoing: number; answers: { name: string; business: string | null; answer: string }[]; canCancel: boolean };
type Plans = { milestones: { id: string; title: string; targetOn: string; status: string; statusLabel: string; reachedBy: string | null; reachedAt: string | null }[]; milestoneSummary: string;
  meetings: Meeting[]; history: { by: string; action: string; detail: string; at: string }[];
  tasks: Task[]; taskSummary: string; documentLimit: number;
  documents: { id: string; title: string; filename: string; contentType: string; sizeBytes: number; sha256: string; addedBy: string; addedAt: string; canRemove: boolean }[]; people: { id: string; name: string; business: string | null }[] };
type Task = { id: string; title: string; assignedTo: { id: string; name: string }; mine: boolean; dueOn: string | null; status: string; statusLabel: string; addedBy: string;
  doneBy: string | null; doneAt: string | null; canMark: boolean; canReassign: boolean };
const ANSWER: Record<string, string> = { going: 'Going', not_going: 'Not going', no_answer: 'No answer yet' };
const ACTION: Record<string, string> = { milestone_added: 'added milestone', milestone_reached: 'marked reached', milestone_reopened: 'reopened milestone', meeting_scheduled: 'scheduled meeting',
  meeting_going: 'is going to', meeting_not_going: 'is not going to', meeting_canceled: 'canceled meeting', task_added: 'added task', task_done: 'marked done',
  task_reopened: 'reopened task', task_reassigned: 'reassigned task', document_added: 'added document', document_removed: 'removed document' };
const size = (n: number) => n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

// RR-130 (C21-0214, C21-0215; matching member app R-131): milestones, meetings and the room history, for people in the room only.
function RoomPlans({ id, back, pl }: { id: string; back: string; pl: Awaited<ReturnType<typeof api<Plans>>> }) {
  if (!pl.ok) return <ApiNotice error={pl} />;
  const p = pl.data;
  const upcoming = p.meetings.filter(m => !m.past).reverse(); const earlier = p.meetings.filter(m => m.past);
  const meeting = (m: Meeting) => (
    <div key={m.id} className="row" data-testid="room-meeting" data-meeting={m.title}><div><b>{m.title}</b> {m.status === 'canceled' ? <Tag>Canceled</Tag> : null}
      <div className="small muted">{m.when} · {m.durationMin} minutes{m.place ? ` · ${m.place}` : ''}{m.videoUrl ? <> · <a href={m.videoUrl} rel="noopener noreferrer" target="_blank">Meeting link</a></> : null}</div>
      {m.agenda ? <div className="small">{m.agenda}</div> : null}
      <div className="small muted" data-testid="meeting-answers">Scheduled by {m.scheduledBy} · {m.going} going, {m.notGoing} not going · {m.answers.map(a => `${a.business ?? a.name}: ${ANSWER[a.answer]}`).join('; ')}</div>
      <div className="small">Your answer: <b data-testid="meeting-my-answer">{ANSWER[m.myAnswer]}</b></div></div>
      <span>{m.status === 'scheduled' && !m.past ? <><Act path={`/v1/spotlight/rooms/${id}/meetings/${m.id}/answer`} back={back} inline><input type="hidden" name="going:b" value="true" /><Btn kind="line">Going</Btn></Act>{' '}
        <Act path={`/v1/spotlight/rooms/${id}/meetings/${m.id}/answer`} back={back} inline><input type="hidden" name="going:b" value="false" /><Btn kind="quiet">Not going</Btn></Act>{' '}</> : null}
        <a className="btn btn-quiet" href={`/api/room-meeting/${id}/${m.id}`}>Calendar file</a>
        {m.canCancel && !m.past ? <> <Act path={`/v1/spotlight/rooms/${id}/meetings/${m.id}/cancel`} back={back} inline><Btn kind="quiet">Cancel meeting</Btn></Act></> : null}</span></div>);
  return (<div className="grid g2">
    <div className="panel" data-testid="room-milestones"><h2>Milestones</h2><p className="small" data-testid="milestone-summary">{p.milestoneSummary}</p>
      {p.milestones.map(m => <div key={m.id} className="row" data-testid="room-milestone" data-milestone={m.title}><div><b>{m.title}</b> <Tag gold={m.status === 'reached'}>{m.statusLabel}</Tag>
        <div className="small muted">Target {dateParts(m.targetOn + 'T12:00:00Z').full}{m.reachedAt ? ` · reached by ${m.reachedBy} on ${dateParts(m.reachedAt).full}` : ''}</div></div>
        <Act path={`/v1/spotlight/rooms/${id}/milestones/${m.id}`} back={back} inline><input type="hidden" name="reached:b" value={m.reachedAt ? 'false' : 'true'} /><Btn kind="line">{m.reachedAt ? 'Reopen' : 'Mark reached'}</Btn></Act></div>)}
      <Act path={`/v1/spotlight/rooms/${id}/milestones`} back={back}><h3>Add a milestone</h3><div className="grid g2"><Field label="Milestone" name="title" required /><Field label="Target date" name="targetOn" type="date" required /></div><Btn>Add milestone</Btn></Act>
    </div>
    <div className="panel" data-testid="room-tasks"><h2>Tasks</h2><p className="small" data-testid="task-summary">{p.taskSummary}</p>
      {p.tasks.map(x => <div key={x.id} className="row" data-testid="room-task" data-task={x.title} data-mine={x.mine ? '1' : '0'}><div><b>{x.title}</b> <Tag gold={x.status === 'done'}>{x.statusLabel}</Tag>
        <div className="small muted">For {x.mine ? 'you' : x.assignedTo.name}{x.dueOn ? ` · due ${dateParts(x.dueOn + 'T12:00:00Z').full}` : ''} · added by {x.addedBy}{x.doneAt ? ` · done by ${x.doneBy} on ${dateParts(x.doneAt).full}` : ''}</div>
        {x.canReassign ? <Act path={`/v1/spotlight/rooms/${id}/tasks/${x.id}`} back={back} inline><Pick label="Assign to" name="assignedTo" options={p.people.map(q => [q.id, q.business ? `${q.name}, ${q.business}` : q.name] as [string, string])} defaultValue={x.assignedTo.id} required /><Btn kind="quiet">Reassign</Btn></Act> : null}</div>
        {x.canMark ? <Act path={`/v1/spotlight/rooms/${id}/tasks/${x.id}`} back={back} inline><input type="hidden" name="done:b" value={x.doneAt ? 'false' : 'true'} /><Btn kind="line">{x.doneAt ? 'Reopen' : 'Mark done'}</Btn></Act> : null}</div>)}
      <Act path={`/v1/spotlight/rooms/${id}/tasks`} back={back}><h3>Add a task</h3><Field label="Task" name="title" required />
        <div className="grid g2"><Pick label="Assign to" name="assignedTo" options={p.people.map(q => [q.id, q.business ? `${q.name}, ${q.business}` : q.name] as [string, string])} required /><Field label="Due date (optional)" name="dueOn" type="date" /></div>
        <p className="small muted">The person you assign is told in the app.</p><Btn>Add task</Btn></Act>
    </div>
    <div className="panel" data-testid="room-documents"><h2>Shared documents</h2><p className="small muted">Only people in this room see these documents. {p.documents.length} of {p.documentLimit}.</p>
      {p.documents.length ? p.documents.map(d => <div key={d.id} className="row" data-testid="room-document" data-doc={d.title}><div><a href={`/api/room-doc/${id}/${d.id}`}><b>{d.title}</b></a>
        <div className="small muted">{d.filename} · {size(d.sizeBytes)} · added by {d.addedBy} on {dateParts(d.addedAt).full}</div><div className="small muted" style={{ wordBreak: 'break-all' }}>SHA-256 {d.sha256}</div></div>
        {d.canRemove ? <Act path={`/v1/spotlight/rooms/${id}/documents/${d.id}`} method="DELETE" back={back} inline><Btn kind="quiet">Remove</Btn></Act> : null}</div>) : <p className="muted small">No documents yet.</p>}
      <form action="/api/room-doc/upload" method="post" encType="multipart/form-data"><h3>Add a document</h3><input type="hidden" name="roomId" value={id} />
        <Field label="Title (optional)" name="title" /><label className="fld"><span>File</span><input type="file" name="file" required /></label>
        <p className="small muted">PDF, Word, Excel, PowerPoint, OpenDocument, RTF, text, CSV, images or ZIP, up to 5 MB.</p><Btn>Add document</Btn></form>
    </div>
    <div className="panel" data-testid="room-meetings"><h2>Meetings</h2><p className="small muted">Times are Central. Only people in this room see these meetings.</p>
      {upcoming.length ? upcoming.map(meeting) : <p className="muted small">No meetings coming up.</p>}
      {earlier.length ? <details><summary className="small">Earlier meetings</summary>{earlier.map(meeting)}</details> : null}
      <Act path={`/v1/spotlight/rooms/${id}/meetings`} back={back}><h3>Schedule a meeting</h3>
        <div className="grid g2"><Field label="Meeting" name="title" required /><Field label="Date and time, Central" name="startsAt:dt" type="datetime-local" required /></div>
        <div className="grid g2"><Field label="Minutes (15 to 480)" name="durationMin:n" type="number" min={15} max={480} defaultValue="60" required /><Field label="Place" name="place" /></div>
        <Field label="Meeting link (https)" name="videoUrl" /><Field label="Agenda" name="agenda" type="textarea" rows={2} /><p className="small muted">Give a place, a meeting link or both. You are marked Going.</p><Btn>Schedule meeting</Btn></Act>
    </div>
    <div className="panel" data-testid="room-history"><h2>Room history</h2>{p.history.length ? p.history.map((h, i) => <div key={i} className="row small" data-testid="room-history-row"><span>{h.by} {ACTION[h.action] ?? h.action}: {h.detail}</span><span className="muted">{dateParts(h.at).full}</span></div>) : <p className="muted small">Nothing yet.</p>}</div>
  </div>);
}

type Inv = { id: string; roomId: string; roomName: string; business: { id: string; name: string }; from: { name: string; business: string | null }; note: string | null; status: string };

export default async function Rooms({ searchParams }: { searchParams: SP }) {
  const sp = (await searchParams) as Awaited<SP> & { invite?: string; city?: string };
  const { biz } = await portalContext('/portal/rooms');
  const back = `/portal/rooms${sp.id ? `?id=${sp.id}` : ''}`;
  if (sp.id) {
    const [r, pl, wb] = await Promise.all([api<{ room: any; members: any[]; posts: any[] }>(`/v1/spotlight/rooms/${sp.id}`), api<Plans>(`/v1/spotlight/rooms/${sp.id}/plans`), api<{ boards: any[] }>('/v1/ecosystem/whiteboards')]);
    // RR-169 (audit N-08): the room's own whiteboards sit inside the room.
    const boards = wb.ok ? wb.data.boards.filter((b: any) => b.roomId === sp.id) : [];
    return (<><Title sub="Room posts are encrypted when stored and visible only to room members.">Collaboration room</Title><Flash sp={sp} />
      {!r.ok ? <ApiNotice error={r} /> : (<div className="grid cols-2-1">
        <div className="panel"><h2>{r.data.room.name}</h2>{r.data.room.description ? <p className="muted">{r.data.room.description}</p> : null}
          <div className="chat">{r.data.posts.map(p => <div key={p.id} className="bubble assistant"><b className="small">{p.author}</b><br />{p.body}<div className="small muted">{dateParts(p.createdAt).long}</div></div>)}</div>
          <Act path={`/v1/spotlight/rooms/${sp.id}/posts`} back={back}><Field label="Post to the room" name="body" type="textarea" required rows={3} /><Btn>Post</Btn></Act></div>
        <div className="panel"><h2>Members</h2>{r.data.members.map((m, i) => <div key={i} className="row"><div><b>{m.name}</b><div className="small muted">{m.business}</div></div><span className="small muted">{human(m.role)}</span></div>)}
          <Act path={`/v1/spotlight/rooms/${sp.id}/join`} back="/portal/rooms"><input type="hidden" name="leave:b" value="true" /><Btn kind="quiet">Leave room</Btn></Act></div>
      </div>)}
      {r.ok ? <div className="panel" data-testid="room-boards" style={{ marginTop: 20 }}><h2>Room whiteboards</h2>
        {boards.length ? boards.map((b: any) => <div key={b.id} className="row"><Link href={`/portal/whiteboard?id=${b.id}`}><b>{b.title}</b></Link><span className="small muted">{b.notes} notes</span></div>) : <p className="muted">No board for this room yet.</p>}
        <p className="small"><Link href="/portal/whiteboard">Start a board for this room</Link> from the Whiteboard page; boards for your own business stay there.</p></div> : null}
      {r.ok && pl ? <RoomPlans id={sp.id} back={back} pl={pl} /> : null}</>);
  }
  const [rooms, pairs, invs] = await Promise.all([api<{ rooms: any[]; myCities: string[] }>(`/v1/spotlight/rooms${sp.city ? `?city=${encodeURIComponent(sp.city)}` : ''}`), biz ? api<{ pairings: any[] }>(`/v1/spotlight/pairings?businessId=${biz.id}`) : null,
    api<{ received: Inv[]; sent: Inv[] }>('/v1/spotlight/room-invites')]);
  const invited = sp.invite && /^[0-9a-f-]{36}$/.test(sp.invite) ? await api<{ business: { name: string } }>(`/v1/businesses/${sp.invite}`) : null;
  const local = rooms.ok ? rooms.data.rooms.filter(r => r.kind === 'local') : [];
  const pending = invs.ok ? invs.data.received.filter(x => x.status === 'pending') : [];
  const hosted = rooms.ok ? rooms.data.rooms.filter(r => r.host) : [];
  return (
    <>
      <Title sub="Industry rooms, local rooms for your city and project rooms for members working together, plus your monthly pairings." steps={['Join your industry room or your city\'s local room, or start a project room.', 'Invite the members you are working with.', 'Share posts, tasks and documents inside the room.']}>Collaboration Rooms</Title>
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
      {rooms.ok ? <div className="panel" data-testid="local-rooms"><h2>Local rooms</h2>
        <p className="small muted">Rooms for business owners in one city. {rooms.data.myCities.length ? `Your businesses are in ${rooms.data.myCities.join(', ')}.` : 'Add your city to your business profile to see your local rooms first.'}</p>
        {local.length ? local.map(r => <div key={r.id} className="row" data-testid="local-room" data-city={r.city}><div><a href={`/portal/rooms?id=${r.id}`}><b>{r.name}</b></a> {r.nearMe ? <Tag gold>Your city</Tag> : null}<div className="small muted">{r.city} · {r.members === 1 ? '1 member' : `${r.members} members`}</div></div>
          {!r.joined && r.openToJoin ? <Act path={`/v1/spotlight/rooms/${r.id}/join`} back="/portal/rooms">{biz ? <input type="hidden" name="businessId" value={biz.id} /> : null}<Btn kind="line">Join</Btn></Act> : r.joined ? <Tag gold>Joined</Tag> : <Tag>By invitation</Tag>}</div>)
          : <p className="muted small">{sp.city ? `No local room for ${sp.city} yet. Open one below.` : 'No local rooms yet. Open one below for your city.'}</p>}
        <form method="get" action="/portal/rooms" className="row"><Field label="Find a city" name="city" defaultValue={sp.city ?? ''} /><Btn kind="line">Show</Btn>{sp.city ? <a href="/portal/rooms" className="small">Show all</a> : null}</form>
      </div> : null}
      <div className="grid g2">
        <div className="panel"><h2>Rooms</h2>{!rooms.ok ? <ApiNotice error={rooms} /> : rooms.data.rooms.length ? rooms.data.rooms.map(r => (
          <div key={r.id} className="row"><div><a href={`/portal/rooms?id=${r.id}`}><b>{r.name}</b></a> <Tag>{human(r.kind)}</Tag>{r.openToJoin ? null : <> <Tag>By invitation</Tag></>}<div className="small muted">{r.city ?? r.industry ?? ''} {r.members === 1 ? '1 member' : `${r.members} members`}</div></div>
            {!r.joined && r.openToJoin ? <Act path={`/v1/spotlight/rooms/${r.id}/join`} back="/portal/rooms">{biz ? <input type="hidden" name="businessId" value={biz.id} /> : null}<Btn kind="line">Join</Btn></Act> : r.joined ? <Tag gold>Joined</Tag> : null}</div>
        )) : <p className="muted">No rooms yet.</p>}</div>
        <div>
          <Act path="/v1/spotlight/rooms" back="/portal/rooms" className="panel" bools={['openToJoin']}><h2>Open a room</h2>
            <Field label="Name" name="name" required /><Pick label="Type" name="kind" options={[['project', 'Project'], ['industry', 'Industry'], ['local', 'Local (one city)']]} required />
            <Field label="City (local rooms only)" name="city" defaultValue={sp.city ?? ''} />
            <Field label="Purpose" name="description" type="textarea" rows={3} /><Check name="openToJoin:b" label="Any member can join (leave unchecked for a private room you invite members into)" />
            {biz ? <input type="hidden" name="businessId" value={biz.id} /> : null}<Btn>Open room</Btn></Act>
          <div className="panel"><h2>Monthly pairings</h2>{!pairs ? <p className="muted">Pairings are made between member businesses.</p> : !pairs.ok ? <ApiNotice error={pairs} /> : pairs.data.pairings.length ? pairs.data.pairings.map((p: any) => (
            <div key={p.id} className="row"><div><b>{p.partner?.name ?? p.with ?? 'Partner'}</b><div className="small muted">{p.month}</div></div>{p.roomId ? <a href={`/portal/rooms?id=${p.roomId}`}>Open room</a> : null}</div>
          )) : <p className="muted">No pairing yet this month.</p>}</div>
        </div>
      </div>
    </>
  );
}
