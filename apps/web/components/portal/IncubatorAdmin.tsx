import { api } from '@/lib/api';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick, Hidden, Tag, human } from '@/components/portal/Kit';
import { stageLabel, COHORT_STATUS, longDate, when } from '@/lib/incubator';

// The incubator office: cohorts, training track, sessions, applications, volunteer mentors, mentor matching and graduation.
type Enr = { id: string; name: string; business: string | null; mentor: string | null; mentorId: string | null; status: string; certificateCode: string | null; itemsDone: number; itemsTotal: number; attendancePct: number; sessionsEnded: number };
type Cohort = { id: string; name: string; description: string | null; startsOn: string; endsOn: string; capacity: number | null; attendanceRequired: number; status: string; enrolled: number; graduated: number;
  track: { id: string; position: number; title: string; description: string | null }[]; sessions: { id: string; title: string; startsAt: string; endsAt: string; location: string | null; trainer: string | null }[]; enrollments: Enr[] };
type Admin = { cohorts: Cohort[];
  applications: { id: string; name: string; email: string | null; business: string | null; cohort: string | null; cohortId: string | null; stage: string; businessIdea: string; goals: string; needsFreeMembership: boolean; appliedAt: string }[];
  mentors: { id: string; name: string; business: string | null; expertise: string[]; bio: string; availability: string | null; status: string; appliedAt: string }[] };
const NEXT: Record<string, [string, string][]> = { planned: [['open', 'Open applications'], ['canceled', 'Cancel']], open: [['running', 'Start training'], ['planned', 'Close applications'], ['canceled', 'Cancel']],
  running: [['finished', 'Mark finished']], finished: [], canceled: [['planned', 'Bring back']] };

export async function IncubatorAdmin({ back }: { back: string }) {
  const r = await api<Admin>('/v1/incubator/admin');
  if (!r.ok) return <ApiNotice error={r} />;
  const { cohorts, applications, mentors } = r.data;
  const open = cohorts.filter(c => !['finished', 'canceled'].includes(c.status));
  const approved = mentors.filter(m => m.status === 'approved');
  const b = back;
  return (
    <div style={{ display: 'grid', gap: 18 }} data-testid="inc-admin">
      <div className="card" style={{ padding: 20 }}><h3>Applications</h3>
        {applications.length ? applications.map(a => <div key={a.id} className="card" style={{ padding: 14, marginBottom: 10 }} data-testid="inc-admin-app">
          <b>{a.name}</b>{a.business ? ` · ${a.business}` : ''} <span className="small muted">{a.email} · {stageLabel(a.stage)} · applied {longDate(a.appliedAt)}{a.cohort ? ` · asked for ${a.cohort}` : ''}</span>
          {a.needsFreeMembership ? <> <Tag gold>Asked for a free membership</Tag></> : null}
          <p className="small"><b>Business or idea:</b> {a.businessIdea}</p><p className="small"><b>Goals:</b> {a.goals}</p>
          {open.length ? <Act path={`/v1/incubator/admin/applications/${a.id}/decision`} back={b}><Hidden name="decision" value="accept" />
            <div style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap' }}><Pick label="Cohort" name="cohortId" options={open.map(c => [c.id, c.name] as [string, string])} required defaultValue={a.cohortId ?? undefined} /><Btn>Accept</Btn></div></Act>
            : <p className="small muted">Add a cohort below before accepting anyone.</p>}
          <Act path={`/v1/incubator/admin/applications/${a.id}/decision`} back={b}><Hidden name="decision" value="decline" />
            <div style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap' }}><Field label="Note to the applicant" name="note" /><Btn kind="quiet">Decline</Btn></div></Act>
          {a.needsFreeMembership ? <p className="small muted">To waive dues, use Let in for free on the Membership tab with the reason Incubator.</p> : null}
        </div>) : <p className="muted">No applications waiting.</p>}</div>

      <div className="card" style={{ padding: 20 }}><h3>Volunteer mentors and trainers</h3>
        {mentors.length ? <div className="rows">{mentors.map(m => <div key={m.id} className="row" data-testid="inc-admin-mentor"><div><b>{m.name}</b>{m.business ? ` · ${m.business}` : ''} <Tag>{human(m.status)}</Tag>
          <div className="small">{m.expertise.join(', ')}</div><div className="small muted">{m.bio}{m.availability ? ` · ${m.availability}` : ''}</div></div>
          <span>{(m.status === 'approved' ? [['pause', 'Pause']] : m.status === 'paused' ? [['approve', 'Approve again']] : [['approve', 'Approve'], ['decline', 'Decline']]).map(([d, l]) =>
            <Act key={d} path={`/v1/incubator/admin/mentors/${m.id}/decision`} back={b} inline><Hidden name="decision" value={d!} /><Btn kind={d === 'approve' ? 'line' : 'quiet'}>{l}</Btn></Act>)}</span></div>)}</div>
          : <p className="muted">No member has offered to mentor yet. Members offer from Incubator in their portal.</p>}</div>

      {cohorts.map(c => <div key={c.id} className="card" style={{ padding: 20 }} data-testid="inc-admin-cohort">
        <h3>{c.name} <Tag>{COHORT_STATUS[c.status] ?? c.status}</Tag></h3>
        <div className="small muted">{longDate(c.startsOn)} to {longDate(c.endsOn)} · {c.enrolled} enrolled{c.capacity ? ` of ${c.capacity}` : ''} · {c.graduated} graduated · attendance needed {c.attendanceRequired}%</div>
        <div style={{ display: 'flex', gap: 6, margin: '8px 0' }}>{(NEXT[c.status] ?? []).map(([s, l]) => <Act key={s} path={`/v1/incubator/admin/cohorts/${c.id}/status`} back={b} inline><Hidden name="status" value={s} /><Btn kind="line">{l}</Btn></Act>)}</div>
        <h4>Training track</h4>
        {c.track.length ? <ol className="small" style={{ margin: '0 0 8px 18px' }}>{c.track.map(t => <li key={t.id}>{t.title}{t.description ? `: ${t.description}` : ''}</li>)}</ol> : <p className="small muted">No training items yet. Nobody can graduate until there is at least one.</p>}
        <Act path={`/v1/incubator/admin/cohorts/${c.id}/track`} back={b}><div style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap' }}><Field label="Training item" name="title" required /><Field label="What it covers" name="description" /><Btn kind="line">Add</Btn></div></Act>
        <h4 style={{ marginTop: 12 }}>Sessions</h4>
        {c.sessions.length ? <div className="rows">{c.sessions.map(s => <div key={s.id} className="row"><div>{s.title}<div className="small muted">{when(s.startsAt)}{s.location ? ` · ${s.location}` : ''}{s.trainer ? ` · ${s.trainer}` : ' · no trainer named'}</div></div></div>)}</div> : <p className="small muted">No sessions yet.</p>}
        <Act path={`/v1/incubator/admin/cohorts/${c.id}/sessions`} back={b}><div style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap' }}>
          <Field label="Session" name="title" required /><Field label="Starts" name="startsAt:dt" type="datetime-local" required /><Field label="Ends" name="endsAt:dt" type="datetime-local" required /><Field label="Where" name="location" />
          {approved.length ? <Pick label="Trainer" name="trainerMentorId" options={approved.map(m => [m.id, m.name] as [string, string])} /> : null}<Btn kind="line">Add session</Btn></div></Act>
        <h4 style={{ marginTop: 12 }}>Entrepreneurs</h4>
        {c.enrollments.length ? <div className="rows">{c.enrollments.map(e => <div key={e.id} className="row" data-testid="inc-admin-enr"><div><b>{e.name}</b>{e.business ? ` · ${e.business}` : ''} <Tag gold={e.status === 'graduated'}>{human(e.status)}</Tag>
          <div className="small muted">{e.itemsDone} of {e.itemsTotal} signed off · attendance {e.sessionsEnded ? `${e.attendancePct}%` : 'no sessions held'} · mentor {e.mentor ?? 'not matched'}{e.certificateCode ? ` · certificate ${e.certificateCode}` : ''}</div></div>
          {e.status === 'enrolled' ? <span style={{ display: 'grid', gap: 6 }}>
            {approved.length ? <Act path={`/v1/incubator/admin/enrollments/${e.id}/mentor`} back={b}><div style={{ display: 'flex', gap: 6, alignItems: 'end' }}><Pick label="Mentor" name="mentorId" options={approved.map(m => [m.id, m.name] as [string, string])} required defaultValue={e.mentorId ?? undefined} /><Btn kind="line">Match</Btn></div></Act> : null}
            <Act path={`/v1/incubator/admin/enrollments/${e.id}/graduate`} back={b} ok="incubatorGraduated"><Btn>Graduate</Btn></Act>
            <Act path={`/v1/incubator/admin/enrollments/${e.id}/withdraw`} back={b}><div style={{ display: 'flex', gap: 6, alignItems: 'end' }}><Field label="Reason" name="reason" required /><Btn kind="quiet">Withdraw</Btn></div></Act>
          </span> : null}</div>)}</div> : <p className="small muted">Nobody accepted into this cohort yet.</p>}
      </div>)}

      <Act path="/v1/incubator/admin/cohorts" back={b} className="card" id="inc-new-cohort"><div style={{ padding: 20, display: 'grid', gap: 10, maxWidth: 640 }}><h3>New cohort</h3>
        <Field label="Name" name="name" required placeholder="Spring 2027" /><Field label="Description" name="description" type="textarea" rows={2} />
        <div style={{ display: 'flex', gap: 8 }}><Field label="First day" name="startsOn" type="date" required /><Field label="Last day" name="endsOn" type="date" required /></div>
        <div style={{ display: 'flex', gap: 8 }}><Field label="Seats" name="capacity:n" type="number" min={1} max={500} /><Field label="Attendance needed to graduate (%)" name="attendanceRequired:n" type="number" min={0} max={100} defaultValue={75} /></div>
        <Btn>Add cohort</Btn></div></Act>
    </div>
  );
}
