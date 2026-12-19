import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { ACADEMY_CATS as CATS, catName, EDUCATION_ONLY } from '@/lib/academy';
import { Stat, Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick, Flash, Tag, Tabs, human } from '@/components/portal/Kit';

const IST: Record<string, string> = { submitted: 'With the education office', approved: 'Approved to teach', returned: 'Returned with a note', suspended: 'Suspended' };

export default async function Classroom({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams; const tab = sp.tab ?? 'courses';
  await portalContext('/portal/classroom');
  const back = `/portal/classroom?tab=${tab}${sp.id ? `&id=${sp.id}` : ''}${sp.cat ? `&cat=${sp.cat}` : ''}`;
  const [me, office] = await Promise.all([api<any>('/v1/classroom/points/me'), api<any>('/v1/classroom/instructors?status=submitted')]);
  const tabs: [string, string][] = [['courses', 'Courses'], ['teach', 'Teach in the Academy'], ['mine', 'Courses I teach'], ['levels', 'Levels'], ['mentors', 'Mentorship']];
  if (office.ok) tabs.push(['office', `Instructor applications${office.data.instructors.length ? ` (${office.data.instructors.length})` : ''}`]);
  return (
    <>
      <Title sub="Courses from THE NET, approved member instructors and partners. Points come only from real activity and have no cash value.">Classroom</Title>
      <Flash sp={sp} />
      {me.ok ? <div className="grid g4" style={{ marginBottom: 20 }}><Stat n={me.data.points} label="Your points" gold /><Stat n={`Level ${me.data.level}`} label={me.data.levelName} />
        <Stat n={me.data.next ? me.data.next.pointsNeeded : '—'} label={me.data.next ? `Points to ${me.data.next.name}` : 'Top level reached'} gold /><Stat n={<a href="/portal/classroom?tab=levels">View</a>} label="Levels" /></div> : null}
      <Tabs base="/portal/classroom" current={tab} tabs={tabs} />
      {sp.id ? <Course id={sp.id} back={back} /> : tab === 'courses' ? <Courses q={sp.cat ? `?category=${sp.cat}` : ''} cat={sp.cat} /> : tab === 'teach' ? <Teach back={back} />
        : tab === 'mine' ? <Mine back={back} /> : tab === 'office' ? <Office back={back} /> : tab === 'levels' || tab === 'leaders' ? <Levels /> : <Mentors back={back} />}
    </>
  );
}
async function Courses({ q, cat, chips = true }: { q: string; cat?: string; chips?: boolean }) {
  const r = await api<{ courses: any[] }>(`/v1/classroom/courses${q}`);
  if (!r.ok) return <ApiNotice error={r} />;
  return (<>
    {chips ? <nav className="chips" aria-label="Categories" data-testid="course-cats"><a className="chip" href="/portal/classroom" aria-current={!cat ? 'true' : undefined}>All</a>
      {CATS.map(([k, l]) => <a key={k} className="chip" href={`/portal/classroom?cat=${k}`} aria-current={cat === k ? 'true' : undefined}>{l}</a>)}</nav> : null}
    <div className="grid g3">{r.data.courses.length ? r.data.courses.map(c => (
    <a key={c.id} href={`/portal/classroom?id=${c.id}`} className="panel" style={{ textDecoration: 'none' }} data-testid="course-card"><Tag gold>{catName(c.category)}</Tag> {c.status !== 'published' ? <Tag>{human(c.status)}</Tag> : null}<h2 style={{ marginTop: 10 }}>{c.title}</h2>
      <p className="small muted" data-testid="course-teacher">{c.teacher?.line ?? c.instructor} · {c.lessons} lessons{c.minLevel > 1 ? ` · opens at level ${c.minLevel}` : ''}</p><p className="small">{c.summary}</p>
      <div className="small"><b>{c.completedLessons}</b> of {c.lessons} done</div></a>)) : <div className="panel"><p className="muted">No published courses in this category yet.</p></div>}</div></>);
}
function Teacher({ t }: { t: any }) {
  if (!t) return null;
  return (
    <div className="panel" data-testid="course-teacher-panel"><h3>{t.line}</h3>
      {t.business ? <p className="small">{t.business.slug ? <a href={`/m/${t.business.slug}`}>{t.business.name}</a> : t.business.name}</p> : null}
      {t.bio ? <p className="small">{t.bio}</p> : null}
      {t.website ? <p className="small"><a href={t.website} target="_blank" rel="noopener noreferrer">{t.website}</a></p> : null}
      {t.credentials?.length ? <div className="small" data-testid="teacher-credentials">{t.credentials.map((c: any, i: number) => <div key={i}>{c.label}{c.issuer ? `, ${c.issuer}` : ''} <span className="muted">checked by THE NET {dateParts(c.checkedAt).long}</span></div>)}</div> : null}
      {t.disclosure ? <p className="small" data-testid="teacher-disclosure"><b>Disclosure.</b> {t.disclosure}</p> : null}
      <p className="small muted">{EDUCATION_ONLY}</p>
    </div>
  );
}
async function Course({ id, back }: { id: string; back: string }) {
  const r = await api<any>(`/v1/classroom/courses/${id}`);
  if (!r.ok) return <ApiNotice error={r} />;
  const c = r.data.course;
  const ev = c.editor ? await api<{ events: any[] }>(`/v1/events?from=${encodeURIComponent(new Date().toISOString())}&limit=100`) : null;
  const evOpts: [string, string][] = ev?.ok ? ev.data.events.filter((e: any) => e.status !== 'canceled').map((e: any) => [e.id, `${e.title}, ${dateParts(e.startsAt).long}`]) : [];
  return (
    <>
      <div className="panel"><h2>{c.title} <Tag>{human(c.status)}</Tag></h2><p className="muted">{catName(c.category)}</p><p>{c.summary}</p>
        {c.locked ? <p className="flash bad">This course opens at level {c.minLevel}.</p> : null}
        {c.officeNote ? <p className="flash bad" data-testid="course-office-note"><b>Note from the education office.</b> {c.officeNote}</p> : null}
        {c.liveClass ? <p className="small" data-testid="course-live"><b>Live class.</b> <a href={c.liveClass.link}>{c.liveClass.title}</a>, {dateParts(c.liveClass.startsAt).long}</p> : null}
        {r.data.certificate ? <p className="flash ok">Certificate {r.data.certificate.number} issued {dateParts(r.data.certificate.issuedAt).long}. Anyone can check it at /v1/classroom/certificates/{r.data.certificate.number}.</p> : null}
        {c.editor && c.status === 'draft' ? <Act path={`/v1/classroom/courses/${id}/status`} back={back} ok="courseSent" className="panel" id="send-course"><h3>Send for approval</h3>
          <input type="hidden" name="status" value="pending" />
          <label className="small chk"><input type="checkbox" name="confirm.ownMaterial:b" required /> This is my own material, or I have permission to use it.</label>
          <label className="small chk"><input type="checkbox" name="confirm.educationOnly:b" required /> It is education only and gives no legal, tax, investment, lending or counseling advice.</label>
          <label className="small chk"><input type="checkbox" name="confirm.noPromises:b" required /> It promises no result, such as a loan, a score or an income.</label>
          <label className="small chk"><input type="checkbox" name="confirm.disclosureCurrent:b" required /> My disclosure of any related service I or my business sell is current.</label>
          <Btn kind="line">Send for approval</Btn></Act> : null}
        {c.attestedAt ? <p className="small muted">Confirmed by the instructor {dateParts(c.attestedAt).long}.</p> : null}
      </div>
      <Teacher t={c.teacher} />
      {c.editor ? <Act path={`/v1/classroom/courses/${id}/live`} back={back} className="panel" id="course-live-form"><h3>Live class</h3>
        <p className="small muted">Link a workshop or training session from Events. Learners see its date and a link to sign up.</p>
        {evOpts.length ? <Pick label="Event" name="eventId" options={evOpts} required defaultValue={c.liveClass?.eventId} /> : <p className="small muted">Create the event in Events first, then link it here.</p>}
        {evOpts.length ? <Btn kind="quiet">Link live class</Btn> : null}</Act> : null}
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
            <Pick label="Type" name="kind" options={[['text', 'Text'], ['video', 'Video link'], ['document', 'Document link'], ['audio', 'Audio link'], ['quiz', 'Quiz']]} required /></div>
            <Field label="Lesson text" name="body" type="textarea" rows={3} /><Field label="Link for video, document or audio" name="mediaUrl" type="url" placeholder="https://" />
            <Field label="Quiz questions" name="quizText" type="textarea" rows={6} />
            <p className="small muted" data-testid="quiz-help">For a quiz, type each question on its own line with its answers on the lines under it. Put a * in front of the right answer. Leave a blank line between questions. Learners pass at 70 percent.</p>
            <Btn kind="quiet">Add lesson</Btn></Act> : null}
        </div>))}
      {c.editor ? <Act path={`/v1/classroom/courses/${id}/modules`} back={back} className="panel"><h2>Add a module</h2><Field label="Module title" name="title" required /><Btn kind="line">Add module</Btn></Act> : null}
    </>
  );
}
async function Teach({ back }: { back: string }) {
  const r = await api<any>('/v1/classroom/instructor/me');
  if (!r.ok) return <ApiNotice error={r} />;
  const p = r.data.profile; const creds: any[] = p?.credentials ?? [];
  const rows = [0, 1, 2].map(i => creds[i] ?? null);
  return (
    <div className="grid g2">
      <div>
        <div className="panel" data-testid="teach-how"><h2>How teaching works</h2>
          <p className="small">1. Apply once. Say who you are, what you teach, your experience, and whether you teach as yourself or for your member business.</p>
          <p className="small">2. The education office approves you for specific categories, or returns your application with a note. Credentials show on your courses only after the office checks them.</p>
          <p className="small">3. Build your course in modules and lessons: written text, video, document or audio links, and quizzes. You can link a live class from Events.</p>
          <p className="small">4. Send it in. You confirm it is your own material, education only, promises no result, and your disclosure is current. The office publishes it or returns it with notes.</p>
          <p className="small muted">{EDUCATION_ONLY} If you or your business sell a service related to what you teach, say so in your disclosure. Learners see it on every course you teach.</p>
        </div>
        {p ? <div className="panel" data-testid="teach-status"><h2>Your instructor profile <Tag gold>{IST[p.status]}</Tag></h2>
          {p.officeNote ? <p className="flash bad"><b>Note from the education office.</b> {p.officeNote}</p> : null}
          <p className="small">Approved to teach: {p.approvedCategories.length ? p.approvedCategories.map(catName).join(', ') : 'none yet'}</p>
          {creds.map(c => <div key={c.id} className="small">{c.label} <Tag>{c.status === 'checked' ? 'Checked' : c.status === 'not_confirmed' ? 'Not confirmed' : 'Not checked yet'}</Tag></div>)}
          {r.data.courses.length ? <p className="small">Your courses: {r.data.courses.map((c: any) => `${c.title} (${human(c.status)})`).join(', ')}</p> : null}
          {p.status === 'approved' ? <p className="small"><a href="/portal/classroom?tab=mine">Create a course</a></p> : null}</div> : null}
      </div>
      {p?.status === 'suspended' ? <div className="panel"><p>Your teaching is suspended. Contact the education office.</p></div> :
      <Act path="/v1/classroom/instructor/apply" back="/portal/classroom?tab=teach" ok="teachApplied" className="panel" id="teach-apply"><h2>{p ? 'Update your application' : 'Apply to teach'}</h2>
        <Pick label="I teach" name="teachingAs" options={[['self', 'As myself'], ...(r.data.businesses.length ? [['business', 'For my member business']] as [string, string][] : [])]} required defaultValue={p?.teachingAs ?? 'self'} />
        {r.data.businesses.length ? <Pick label="Member business" name="businessId" options={r.data.businesses.map((b: any) => [b.id, b.name])} defaultValue={p?.businessId ?? undefined} /> : null}
        <Field label="Name shown on your courses" name="displayName" required defaultValue={p?.displayName} />
        <Field label="Short bio learners see" name="bio" type="textarea" rows={3} required defaultValue={p?.bio} />
        <Field label="Your experience with what you will teach" name="experience" type="textarea" rows={3} required defaultValue={p?.experience} />
        <Field label="Website" name="website" type="url" placeholder="https://" defaultValue={p?.website ?? undefined} />
        <fieldset style={{ border: 0, padding: 0 }}><legend className="small"><b>Categories you want to teach</b></legend>
          <div className="grid g2">{CATS.map(([k, l]) => <label key={k} className="small chk"><input type="checkbox" name="categories:a" value={k} defaultChecked={p?.categories.includes(k)} /> {l}</label>)}</div></fieldset>
        <Field label="Disclosure of any related service you or your business sell" name="disclosure" type="textarea" rows={2} defaultValue={p?.disclosure ?? undefined} />
        <h3>Credentials</h3><p className="small muted">A license, certification or degree. Add the number or a link to a document so the office can check it.</p>
        {rows.map((c, i) => <div key={i} className="grid g2"><Field label={`Credential ${i + 1}`} name={`credentials[${i}].label`} defaultValue={c?.label} /><Field label="Issued by" name={`credentials[${i}].issuer`} defaultValue={c?.issuer ?? undefined} />
          <Field label="Number" name={`credentials[${i}].number`} defaultValue={c?.number ?? undefined} /><Field label="Document link" name={`credentials[${i}].documentUrl`} type="url" placeholder="https://" defaultValue={c?.documentUrl ?? undefined} /></div>)}
        <Btn>{p ? 'Send changes to the office' : 'Send application'}</Btn></Act>}
    </div>
  );
}
async function Office({ back }: { back: string }) {
  const r = await api<{ instructors: any[] }>('/v1/classroom/instructors');
  if (!r.ok) return <ApiNotice error={r} />;
  return (
    <>{r.data.instructors.length ? r.data.instructors.map(p => (
      <div key={p.id} className="panel" data-testid="office-instructor"><h2>{p.displayName} <Tag gold>{IST[p.status]}</Tag> {p.kind === 'partner' ? <Tag>Partner</Tag> : null}</h2>
        <p className="small muted">{p.teachingAs === 'business' ? `Teaching for ${p.businessName}` : 'Teaching as themselves'} · updated {dateParts(p.updatedAt).long}</p>
        <p className="small">{p.bio}</p><p className="small"><b>Experience.</b> {p.experience}</p>
        {p.website ? <p className="small"><a href={p.website} target="_blank" rel="noopener noreferrer">{p.website}</a></p> : null}
        {p.disclosure ? <p className="small"><b>Disclosure.</b> {p.disclosure}</p> : null}
        <p className="small">Asked for: {p.categories.map(catName).join(', ')}{p.approvedCategories.length ? `. Approved: ${p.approvedCategories.map(catName).join(', ')}` : ''}</p>
        <Act path={`/v1/classroom/instructors/${p.id}/review`} back={back} ok="instructorReviewed">
          {p.credentials.length ? <><h3>Credentials</h3>{p.credentials.map((c: any) => <div key={c.id} className="grid g2"><div className="small"><b>{c.label}</b>{c.issuer ? `, ${c.issuer}` : ''}{c.number ? ` · number ${c.number}` : ''}
            {c.documentUrl ? <> · <a href={c.documentUrl} target="_blank" rel="noopener noreferrer">document</a></> : null}</div>
            <Pick label="Check" name={`credentialChecks.${c.id}`} options={[['listed', 'Not checked yet'], ['checked', 'Checked'], ['not_confirmed', 'Could not confirm']]} required defaultValue={c.status} /></div>)}</> : null}
          <fieldset style={{ border: 0, padding: 0 }}><legend className="small"><b>Approve for these categories</b></legend>
            <div className="grid g2">{CATS.map(([k, l]) => <label key={k} className="small chk"><input type="checkbox" name="categories:a" value={k} defaultChecked={(p.approvedCategories.length ? p.approvedCategories : p.categories).includes(k)} /> {l}</label>)}</div></fieldset>
          <Field label="Note to the instructor" name="note" type="textarea" rows={2} />
          <Pick label="Decision" name="decision" options={p.status === 'suspended' ? [['reinstate', 'Reinstate for a new review']] : [['approve', 'Approve'], ['return', 'Return with a note'], ['suspend', 'Suspend and take courses down']]} required />
          <Btn kind="line">Save decision</Btn></Act>
      </div>)) : <div className="panel"><p className="muted">No instructor applications yet.</p></div>}
      <Act path="/v1/classroom/instructors/partner" back={back} className="panel" id="add-partner"><h2>Add a partner instructor</h2><p className="small muted">For a teacher who is not a member. The office writes their courses for them.</p>
        <Field label="Name" name="displayName" required /><Field label="Bio" name="bio" type="textarea" rows={2} required /><Field label="Experience" name="experience" type="textarea" rows={2} required />
        <Field label="Website" name="website" type="url" placeholder="https://" /><Field label="Disclosure" name="disclosure" type="textarea" rows={2} />
        <div className="grid g2">{CATS.map(([k, l]) => <label key={k} className="small chk"><input type="checkbox" name="categories:a" value={k} /> {l}</label>)}</div>
        <Btn kind="line">Add partner</Btn></Act>
    </>
  );
}
async function Mine({ back }: { back: string }) {
  const [r, off] = await Promise.all([api<any>('/v1/classroom/instructor/me'), api<any>('/v1/classroom/instructors?status=approved')]);
  const p = r.ok ? r.data.profile : null;
  const mine: [string, string][] = p?.status === 'approved' ? CATS.filter(([k]) => p.approvedCategories.includes(k)) : [];
  const partners: [string, string][] = off.ok ? off.data.instructors.filter((x: any) => x.kind === 'partner').map((x: any) => [x.id, x.displayName]) : [];
  return (
    <div className="grid g2">
      <div><Courses q="?mine=true" chips={false} /></div>
      {mine.length || off.ok ? <Act path="/v1/classroom/courses" back={back} next="/portal/classroom?id={id}" className="panel" id="create-course"><h2>Create a course</h2>
        <Field label="Title" name="title" required /><Field label="Summary" name="summary" type="textarea" required rows={3} />
        <div className="grid g3"><Pick label="Category" name="category" options={off.ok ? CATS : mine} required /><Pick label="Who can take it" name="access" options={[['member', 'Members'], ['free', 'Anyone, free, also listed on the public Academy page'], ['premium', 'Premium members']]} required defaultValue="member" />
          <Field label="Opens at level" name="minLevel:n" type="number" min={1} max={9} defaultValue={1} /></div>
        {off.ok ? <div className="grid g2"><Pick label="Presented by (office)" name="presentedBy" options={[['instructor', 'Me as instructor'], ['network', 'THE NET']]} defaultValue="instructor" />
          {partners.length ? <Pick label="Or for a partner" name="instructorProfileId" options={partners} /> : null}</div> : null}
        <p className="small muted">A course is published after the education office reviews it.</p><Btn>Create course</Btn></Act>
        : <div className="panel" data-testid="teach-first"><h2>Teach in the Academy</h2><p>Apply to teach first. The education office approves each instructor for the categories they teach.</p><p><a href="/portal/classroom?tab=teach">Apply to teach</a></p></div>}
    </div>
  );
}
async function Levels() {
  const lv = await api<{ levels: any[]; rules: any[] }>('/v1/classroom/levels');
  return (
    <div className="panel"><h2>Levels</h2>{!lv.ok ? <ApiNotice error={lv} /> : (<>{lv.data.levels.map(l => <div key={l.level} className="row"><span>Level {l.level} · {l.name}</span><span className="muted">{l.minPoints} points</span></div>)}
      <h3 style={{ marginTop: 16 }}>How points are earned</h3>{lv.data.rules.map(r => <div key={r.event} className="row small"><span>{human(r.event)}</span><span>{r.points} points, up to {r.dailyCap} a day</span></div>)}</>)}</div>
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
