import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Stat, Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick, Flash, Tag, Tabs, human } from '@/components/portal/Kit';

const CATS: [string, string][] = [['starting', 'Starting a business'], ['funding', 'Funding'], ['credit', 'Business credit'], ['govcon', 'Government contracting'], ['grants', 'Grants'], ['sales_marketing', 'Sales and marketing'], ['ai', 'AI for business'], ['social', 'Social media'], ['real_estate', 'Real estate'], ['construction', 'Construction'], ['leadership', 'Leadership'], ['compliance', 'Compliance'], ['accounting', 'Accounting'], ['operations', 'Operations']];

export default async function Classroom({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams; const tab = sp.tab ?? 'courses';
  await portalContext('/portal/classroom');
  const back = `/portal/classroom?tab=${tab}${sp.id ? `&id=${sp.id}` : ''}`;
  const me = await api<any>('/v1/classroom/points/me');
  return (
    <>
      <Title sub="Courses, lessons and quizzes from members and the network. Points come only from real activity and have no cash value.">Classroom</Title>
      <Flash sp={sp} />
      {me.ok ? <div className="grid g4" style={{ marginBottom: 20 }}><Stat n={me.data.points} label="Your points" gold /><Stat n={`Level ${me.data.level}`} label={me.data.levelName} />
        <Stat n={me.data.next ? me.data.next.pointsNeeded : '—'} label={me.data.next ? `Points to ${me.data.next.name}` : 'Top level reached'} gold /><Stat n={<a href="/portal/classroom?tab=leaders">View</a>} label="Leaderboard" /></div> : null}
      <Tabs base="/portal/classroom" current={tab} tabs={[['courses', 'Courses'], ['mine', 'Courses I teach'], ['leaders', 'Leaderboard and levels'], ['mentors', 'Mentorship']]} />
      {sp.id ? <Course id={sp.id} back={back} /> : tab === 'courses' ? <Courses q="" /> : tab === 'mine' ? <Mine back={back} /> : tab === 'leaders' ? <Leaders /> : <Mentors back={back} />}
    </>
  );
}
async function Courses({ q }: { q: string }) {
  const r = await api<{ courses: any[] }>(`/v1/classroom/courses${q}`);
  if (!r.ok) return <ApiNotice error={r} />;
  return (<div className="grid g3">{r.data.courses.length ? r.data.courses.map(c => (
    <a key={c.id} href={`/portal/classroom?id=${c.id}`} className="panel" style={{ textDecoration: 'none' }}><Tag gold>{CATS.find(x => x[0] === c.category)?.[1]}</Tag><h2 style={{ marginTop: 10 }}>{c.title}</h2>
      <p className="small muted">{c.instructor} · {c.lessons} lessons{c.minLevel > 1 ? ` · opens at level ${c.minLevel}` : ''}</p><p className="small">{c.summary}</p>
      <div className="small"><b>{c.completedLessons}</b> of {c.lessons} done</div></a>)) : <div className="panel"><p className="muted">No published courses yet.</p></div>}</div>);
}
async function Course({ id, back }: { id: string; back: string }) {
  const r = await api<any>(`/v1/classroom/courses/${id}`);
  if (!r.ok) return <ApiNotice error={r} />;
  const c = r.data.course;
  return (
    <>
      <div className="panel"><h2>{c.title} <Tag>{human(c.status)}</Tag></h2><p className="muted">{c.instructor}</p><p>{c.summary}</p>
        {c.locked ? <p className="flash bad">This course opens at level {c.minLevel}.</p> : null}
        {r.data.certificate ? <p className="flash ok">Certificate {r.data.certificate.number} issued {dateParts(r.data.certificate.issuedAt).long}. Anyone can check it at /v1/classroom/certificates/{r.data.certificate.number}.</p> : null}
        {c.editor && c.status === 'draft' ? <Act path={`/v1/classroom/courses/${id}/status`} back={back}><input type="hidden" name="status" value="pending" /><Btn kind="line">Send for approval</Btn></Act> : null}
      </div>
      {r.data.modules.map((m: any) => (
        <div key={m.id} className="panel"><h2>{m.title}</h2>
          {m.lessons.map((l: any) => (
            <div key={l.id} className="row" style={{ alignItems: 'flex-start', flexDirection: 'column' }}>
              <div><b>{l.title}</b> <Tag>{human(l.kind)}</Tag> {l.completed ? <Tag gold>Done{l.quizScore != null ? ` · ${l.quizScore}%` : ''}</Tag> : null} {!l.open ? <span className="small muted">{l.releaseAt ? `Opens ${dateParts(l.releaseAt).long}` : 'Locked'}</span> : null}</div>
              {l.body ? <p className="pre small">{l.body}</p> : null}{l.mediaUrl ? <a href={l.mediaUrl} target="_blank" rel="noopener noreferrer" className="small">Open the {l.kind}</a> : null}
              {l.open && !l.completed ? <Act path={`/v1/classroom/lessons/${l.id}/complete`} back={back}>
                {l.questions.map((q: any) => (<fieldset key={q.id} style={{ border: 0, padding: 0, margin: '8px 0' }}><legend className="small"><b>{q.prompt}</b></legend>
                  {q.options.map((o: string, i: number) => <label key={i} className="small chk"><input type="radio" name={`answers.${q.id}:n`} value={i} required /> {o}</label>)}</fieldset>))}
                <Btn kind="line">{l.questions.length ? 'Submit answers' : 'Mark complete'}</Btn></Act> : null}
            </div>))}
          {c.editor ? <Act path={`/v1/classroom/modules/${m.id}/lessons`} back={back}><h3>Add a lesson</h3><div className="grid g2"><Field label="Title" name="title" required />
            <Pick label="Type" name="kind" options={[['text', 'Text'], ['video', 'Video'], ['document', 'Document'], ['audio', 'Audio']]} required /></div>
            <Field label="Lesson text" name="body" type="textarea" rows={3} /><Field label="Link for video, document or audio" name="mediaUrl" type="url" placeholder="https://" /><Btn kind="quiet">Add lesson</Btn></Act> : null}
        </div>))}
      {c.editor ? <Act path={`/v1/classroom/courses/${id}/modules`} back={back} className="panel"><h2>Add a module</h2><Field label="Module title" name="title" required /><Btn kind="line">Add module</Btn></Act> : null}
    </>
  );
}
async function Mine({ back }: { back: string }) {
  return (
    <div className="grid g2">
      <div><Courses q="?mine=true" /></div>
      <Act path="/v1/classroom/courses" back={back} next="/portal/classroom?id={id}" className="panel"><h2>Create a course</h2>
        <Field label="Title" name="title" required /><Field label="Summary" name="summary" type="textarea" required rows={3} />
        <div className="grid g3"><Pick label="Category" name="category" options={CATS} required /><Pick label="Who can take it" name="access" options={[['member', 'Members'], ['free', 'Anyone signed in'], ['premium', 'Premium members']]} required defaultValue="member" />
          <Field label="Opens at level" name="minLevel:n" type="number" min={1} max={9} defaultValue={1} /></div>
        <p className="small muted">A course is published after a Classroom approver reviews it.</p><Btn>Create course</Btn></Act>
    </div>
  );
}
async function Leaders() {
  const [lb, lv] = await Promise.all([api<{ leaders: any[] }>('/v1/classroom/leaderboard?period=month'), api<{ levels: any[]; rules: any[] }>('/v1/classroom/levels')]);
  return (
    <div className="grid g2">
      <div className="panel"><h2>This month</h2>{!lb.ok ? <ApiNotice error={lb} /> : lb.data.leaders.length ? lb.data.leaders.map(l => <div key={l.rank} className="row"><span><b>{l.rank}.</b> {l.name}</span><b>{l.points}</b></div>) : <p className="muted">No points earned this month yet.</p>}</div>
      <div className="panel"><h2>Levels</h2>{!lv.ok ? <ApiNotice error={lv} /> : (<>{lv.data.levels.map(l => <div key={l.level} className="row"><span>Level {l.level} · {l.name}</span><span className="muted">{l.minPoints} points</span></div>)}
        <h3 style={{ marginTop: 16 }}>How points are earned</h3>{lv.data.rules.map(r => <div key={r.event} className="row small"><span>{human(r.event)}</span><span>{r.points} points, up to {r.dailyCap} a day</span></div>)}</>)}</div>
    </div>
  );
}
async function Mentors({ back }: { back: string }) {
  const [ms, mine] = await Promise.all([api<{ mentors: any[] }>('/v1/classroom/mentors'), api<{ mentorships: any[] }>('/v1/classroom/mentorships')]);
  return (
    <>
      <div className="grid g2">
        <div className="panel"><h2>Mentors</h2>{!ms.ok ? <ApiNotice error={ms} /> : ms.data.mentors.length ? ms.data.mentors.map(m => (
          <div key={m.userId} className="row" style={{ alignItems: 'flex-start' }}><div style={{ flex: 1 }}><b>{m.name}</b><div className="small muted">{m.topics} · {m.openSlots} open</div></div>
            {m.openSlots ? <Act path="/v1/classroom/mentorships" back={back}><input type="hidden" name="mentorUserId" value={m.userId} /><input name="goals" placeholder="What you want help with" required aria-label="Goals" /><Btn kind="line">Ask</Btn></Act> : null}</div>
        )) : <p className="muted">No mentors listed yet.</p>}</div>
        <Act path="/v1/classroom/mentor-profile" back={back} method="PUT" className="panel" bools={['accepting']}><h2>Offer to mentor</h2>
          <Field label="Topics you can help with" name="topics" type="textarea" required rows={3} /><Field label="How many members at a time" name="capacity:n" type="number" min={1} max={10} defaultValue={2} />
          <label className="small chk"><input type="checkbox" name="accepting:b" defaultChecked /> Accepting new mentees</label><Btn>Save</Btn></Act>
      </div>
      <div className="panel"><h2>Your mentorships</h2>{!mine.ok ? <ApiNotice error={mine} /> : mine.data.mentorships.length ? mine.data.mentorships.map(m => (
        <div key={m.id} className="row" style={{ alignItems: 'flex-start' }}><div style={{ flex: 1 }}><b>{m.role === 'mentor' ? m.mentee : m.mentor}</b> <Tag gold>{human(m.status)}</Tag> <span className="small muted">you are the {m.role}</span>
          <p className="small">{m.goals}</p>{(m.milestones ?? []).map((x: any, i: number) => <div key={i} className="small">{x.done ? 'Done' : 'Open'} · {x.title}</div>)}</div>
          <div className="btns">{m.role === 'mentor' && m.status === 'requested' ? ['accept', 'decline'].map(a => <Act key={a} path={`/v1/classroom/mentorships/${m.id}`} back={back}><input type="hidden" name="action" value={a} /><Btn kind="line">{human(a)}</Btn></Act>) : null}
            {m.status === 'active' ? <Act path={`/v1/classroom/mentorships/${m.id}`} back={back}><input type="hidden" name="action" value="add_milestone" /><input name="title" placeholder="New milestone" required aria-label="Milestone" /><Btn kind="quiet">Add</Btn></Act> : null}</div></div>
      )) : <p className="muted">No mentorships yet.</p>}</div>
    </>
  );
}
