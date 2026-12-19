import Link from 'next/link';
import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick, Check, Hidden, Flash, Tabs, Tag, human } from '@/components/portal/Kit';
import { STAGES, stageLabel, COHORT_STATUS, longDate, when } from '@/lib/incubator';

// Steven, 19 December 2026 (03:12 UTC): the incubator inside the portal. Entrepreneurs see their training, sessions, mentor and certificate.
// Member volunteers offer to mentor or teach, then sign off training and mark attendance.
type Item = { id: string; position: number; title: string; description: string | null; done: boolean; doneAt: string | null; signedBy: string | null; note: string | null };
type Sess = { id: string; title: string; description: string | null; startsAt: string; endsAt: string; location: string | null; trainer: string | null; present: boolean | null };
type Standing = { track: Item[]; sessions: Sess[]; itemsDone: number; itemsTotal: number; sessionsEnded: number; sessionsAttended: number; attendancePct: number };
type Me = {
  applications: { id: string; status: string; cohort: string | null; stage: string; appliedAt: string; reviewNote: string | null; needsFreeMembership: boolean }[];
  enrollment: (Standing & { id: string; status: string; cohort: { id: string; name: string; startsOn: string; endsOn: string; status: string }; attendanceRequired: number;
    mentor: { name: string; business: string | null } | null; graduatedAt: string | null; certificateCode: string | null }) | null;
  mentor: { id: string; status: string; expertise: string[]; bio: string; availability: string | null; reviewNote: string | null } | null;
  mentees: (Standing & { enrollmentId: string; name: string; business: string | null; cohort: string; status: string; attendanceRequired: number })[];
  teaching: { id: string; title: string; cohort: string; startsAt: string; endsAt: string; location: string | null; roster: { enrollmentId: string; name: string; present: boolean | null }[] }[];
};
type Ov = { cohorts: { id: string; name: string; status: string; startsOn: string }[] };
const APP_STATUS: Record<string, string> = { applied: 'With the incubator team', accepted: 'Accepted', declined: 'Not accepted this time', withdrawn: 'Withdrawn' };
const MENTOR_STATUS: Record<string, string> = { applied: 'Waiting for the incubator team', approved: 'Approved', declined: 'Not approved', paused: 'Paused' };

export default async function IncubatorPortal({ searchParams }: { searchParams: Promise<Awaited<SP>> }) {
  const sp = await searchParams;
  const { me } = await portalContext('/portal/incubator');
  const r = await api<Me>('/v1/incubator/me');
  if (!r.ok) return <><Title>Incubator</Title><ApiNotice error={r} /></>;
  const m = r.data;
  const tab = ['apply', 'mentor'].includes(sp.tab ?? '') ? sp.tab! : 'program';
  return (
    <>
      <Title sub="The training program for young and new business owners, taught by member volunteers." steps={['Apply and the incubator team places you in a cohort.', 'Go to the sessions and work through the training with your mentor.', 'When every item is signed off and your attendance is high enough, you graduate.', 'Members can volunteer to mentor or teach.']}>Incubator</Title>
      <Flash sp={sp} />
      <Tabs base="/portal/incubator" current={tab} tabs={[['program', 'My training'], ['apply', 'Apply'], ['mentor', m.mentor?.status === 'approved' ? 'Mentoring and teaching' : 'Volunteer']]} />
      {tab === 'program' ? <Program m={m} /> : tab === 'apply' ? <Apply m={m} businesses={me.businesses} /> : <Mentor m={m} businesses={me.businesses} />}
    </>
  );
}

function Program({ m }: { m: Me }) {
  const e = m.enrollment;
  if (!e) {
    const a = m.applications[0];
    return <div className="card" style={{ padding: 20 }} data-testid="inc-no-enrollment">
      {a ? <><b>Your application</b> <Tag>{APP_STATUS[a.status] ?? human(a.status)}</Tag><div className="small muted">Sent {longDate(a.appliedAt)} · {stageLabel(a.stage)}{a.cohort ? ` · ${a.cohort}` : ''}</div>
        {a.reviewNote ? <p className="small" style={{ marginTop: 8 }}>{a.reviewNote}</p> : null}
        {a.status === 'applied' ? <Act path={`/v1/incubator/applications/${a.id}/withdraw`} back="/portal/incubator"><Btn kind="quiet">Withdraw my application</Btn></Act> : null}</>
        : <><p>You're not in the incubator yet.</p><Link className="btn btn-gold" href="/portal/incubator?tab=apply">Apply</Link></>}
    </div>;
  }
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="card" style={{ padding: 20 }} data-testid="inc-enrollment">
        <b>{e.cohort.name}</b> <Tag gold={e.status === 'graduated'}>{e.status === 'graduated' ? 'Graduated' : e.status === 'withdrawn' ? 'Withdrawn' : COHORT_STATUS[e.cohort.status] ?? human(e.cohort.status)}</Tag>
        <div className="small muted">{longDate(e.cohort.startsOn)} to {longDate(e.cohort.endsOn)}</div>
        <p className="small" style={{ marginTop: 8 }} data-testid="inc-progress">Training: {e.itemsDone} of {e.itemsTotal} signed off. Attendance: {e.sessionsEnded ? `${e.attendancePct}% of ${e.sessionsEnded} sessions so far` : 'no sessions held yet'} (you need {e.attendanceRequired}%).</p>
        <p className="small">{e.mentor ? <>Your mentor: <b>{e.mentor.name}</b>{e.mentor.business ? `, ${e.mentor.business}` : ''}</> : 'Your mentor will be named here once the incubator team matches you.'}</p>
        {e.certificateCode ? <p data-testid="inc-cert-link"><Link className="btn btn-gold" href={`/incubator/certificate/${e.certificateCode}`}>See my certificate</Link> <span className="small muted">Number {e.certificateCode}</span></p> : null}
      </div>
      <div className="card" style={{ padding: 20 }}><h3>Training</h3>
        {e.track.length ? <ol style={{ margin: '0 0 0 18px' }}>{e.track.map(i => <li key={i.id} data-testid="inc-item" style={{ marginBottom: 8 }}><b>{i.title}</b> {i.done ? <Tag gold>Signed off</Tag> : <Tag>Not yet</Tag>}
          {i.description ? <div className="small">{i.description}</div> : null}{i.done ? <div className="small muted">Signed off {longDate(i.doneAt)}{i.signedBy ? ` by ${i.signedBy}` : ''}{i.note ? `: ${i.note}` : ''}</div> : null}</li>)}</ol>
          : <p className="muted">The incubator team is setting up the training for this cohort.</p>}</div>
      <div className="card" style={{ padding: 20 }}><h3>Sessions</h3>
        {e.sessions.length ? <div className="rows">{e.sessions.map(s => <div key={s.id} className="row" data-testid="inc-session"><div><b>{s.title}</b><div className="small muted">{when(s.startsAt)}{s.location ? ` · ${s.location}` : ''}{s.trainer ? ` · taught by ${s.trainer}` : ''}</div></div>
          <span className="small">{s.present === true ? 'You were there' : s.present === false ? 'Missed' : new Date(s.endsAt) < new Date() ? 'Not marked yet' : 'Coming up'}</span></div>)}</div>
          : <p className="muted">No sessions are scheduled yet.</p>}</div>
    </div>
  );
}

async function Apply({ m, businesses }: { m: Me; businesses: { id: string; name: string }[] }) {
  if (m.enrollment?.status === 'enrolled') return <p className="muted">You're already in a cohort.</p>;
  const open = m.applications.find(a => a.status === 'applied');
  if (open) return <p className="muted" data-testid="inc-already-applied">Your application is with the incubator team. You'll see their answer under My training.</p>;
  const ov = await api<Ov>('/v1/incubator/overview', { auth: false });
  const cohorts = ov.ok ? ov.data.cohorts.filter(c => ['open', 'planned'].includes(c.status)) : [];
  return (
    <Act path="/v1/incubator/apply" back="/portal/incubator?tab=apply" next="/portal/incubator" ok="incubatorApplied" bools={['needsFreeMembership']} className="card" id="inc-apply">
      <div style={{ padding: 20, display: 'grid', gap: 12, maxWidth: 640 }}>
        <Pick label="Where are you" name="stage" options={STAGES} required />
        {cohorts.length ? <Pick label="Cohort (leave empty for the next one)" name="cohortId" options={cohorts.map(c => [c.id, `${c.name}, starts ${longDate(c.startsOn)}`] as [string, string])} /> : null}
        {businesses.length ? <Pick label="Your business on THE NET (if you have one)" name="businessId" options={businesses.map(b => [b.id, b.name] as [string, string])} /> : null}
        <Field label="Your business or idea" name="businessIdea" type="textarea" required />
        <Field label="What you want to get out of the incubator" name="goals" type="textarea" required rows={3} />
        <Check label="I can't afford membership dues right now" name="needsFreeMembership:b" />
        <Btn>Send my application</Btn>
      </div>
    </Act>
  );
}

function Mentor({ m, businesses }: { m: Me; businesses: { id: string; name: string }[] }) {
  const mt = m.mentor;
  if (mt?.status !== 'approved') return (
    <div style={{ display: 'grid', gap: 16 }}>
      {mt ? <div className="card" style={{ padding: 20 }} data-testid="inc-mentor-status"><b>Your offer to mentor</b> <Tag>{MENTOR_STATUS[mt.status] ?? human(mt.status)}</Tag>{mt.reviewNote ? <p className="small">{mt.reviewNote}</p> : null}</div> : null}
      {mt?.status === 'declined' ? null : <Act path="/v1/incubator/mentor/apply" back="/portal/incubator?tab=mentor" className="card" id="inc-mentor-apply">
        <div style={{ padding: 20, display: 'grid', gap: 12, maxWidth: 640 }}>
          <p className="small">Active members can offer to mentor an entrepreneur or teach a session. The incubator team approves each volunteer.</p>
          {businesses.length ? <Pick label="Your business" name="businessId" options={businesses.map(b => [b.id, b.name] as [string, string])} /> : null}
          <Field label="What you can teach (separate with commas)" name="expertise:a" required placeholder="Pricing, bookkeeping, sales" defaultValue={mt?.expertise.join(', ')} />
          <Field label="About you" name="bio" type="textarea" required defaultValue={mt?.bio} />
          <Field label="When you're available" name="availability" defaultValue={mt?.availability ?? ''} />
          <Btn>{mt ? 'Update my offer' : 'Offer to mentor or teach'}</Btn>
        </div>
      </Act>}
    </div>
  );
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="card" style={{ padding: 20 }}><h3>Your entrepreneurs</h3>
        {m.mentees.length ? m.mentees.map(x => <div key={x.enrollmentId} style={{ marginBottom: 18 }} data-testid="inc-mentee"><b>{x.name}</b>{x.business ? ` · ${x.business}` : ''} <span className="small muted">{x.cohort} · {x.itemsDone} of {x.itemsTotal} signed off · attendance {x.attendancePct}% (needs {x.attendanceRequired}%)</span>
          <div className="rows">{x.track.map(i => <div key={i.id} className="row"><div>{i.title}{i.done ? <div className="small muted">Signed off {longDate(i.doneAt)}</div> : null}</div>
            {x.status !== 'enrolled' ? null : i.done
              ? <Act path={`/v1/incubator/enrollments/${x.enrollmentId}/progress/${i.id}`} back="/portal/incubator?tab=mentor" inline><Hidden name="done:b" value="false" /><Btn kind="quiet">Reopen</Btn></Act>
              : <Act path={`/v1/incubator/enrollments/${x.enrollmentId}/progress/${i.id}`} back="/portal/incubator?tab=mentor" inline><Hidden name="done:b" value="true" /><Btn kind="line">Sign off</Btn></Act>}</div>)}</div></div>)
          : <p className="muted">The incubator team hasn't matched you with anyone yet.</p>}</div>
      <div className="card" style={{ padding: 20 }}><h3>Sessions you teach</h3>
        {m.teaching.length ? m.teaching.map(s => <div key={s.id} style={{ marginBottom: 16 }} data-testid="inc-teaching"><b>{s.title}</b> <span className="small muted">{s.cohort} · {when(s.startsAt)}{s.location ? ` · ${s.location}` : ''}</span>
          {new Date(s.startsAt) > new Date() ? <p className="small muted">You can mark who came once the session starts.</p> :
            <div className="rows">{s.roster.map(p => <div key={p.enrollmentId} className="row"><div>{p.name} <span className="small muted">{p.present === true ? 'Present' : p.present === false ? 'Absent' : 'Not marked'}</span></div>
              <span><Act path={`/v1/incubator/sessions/${s.id}/attendance`} back="/portal/incubator?tab=mentor" inline><Hidden name="enrollmentId" value={p.enrollmentId} /><Hidden name="present:b" value="true" /><Btn kind="line">Present</Btn></Act>{' '}
                <Act path={`/v1/incubator/sessions/${s.id}/attendance`} back="/portal/incubator?tab=mentor" inline><Hidden name="enrollmentId" value={p.enrollmentId} /><Hidden name="present:b" value="false" /><Btn kind="quiet">Absent</Btn></Act></span></div>)}</div>}</div>)
          : <p className="muted">No sessions are assigned to you yet.</p>}</div>
    </div>
  );
}
