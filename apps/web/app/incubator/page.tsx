import Link from 'next/link';
import { PageHead } from '@/components/Bits';
import { pageMeta } from '@/lib/seo';
import { api, currentUser } from '@/lib/api';
import { STAGES, COHORT_STATUS, longDate } from '@/lib/incubator';
import { ProgramUnderwriter } from '@/components/Underwriter';

export const metadata = pageMeta('Incubator', 'THE NET Incubator: a training program for young and new business owners in Dallas–Fort Worth, taught by member business owners who volunteer, with a mentor for every entrepreneur.', '/incubator');
export const dynamic = 'force-dynamic';

type Overview = { cohorts: { id: string; name: string; description: string | null; startsOn: string; endsOn: string; capacity: number | null; attendanceRequired: number; status: string; enrolled: number; graduated: number; track: string[] }[];
  mentors: { id: string; name: string; business: string | null; expertise: string[] }[]; graduates: number };

export default async function Incubator({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  const sp = await searchParams;
  const [r, me] = await Promise.all([api<Overview>('/v1/incubator/overview', { auth: false }), currentUser()]);
  const o = r.ok ? r.data : { cohorts: [], mentors: [], graduates: 0 };
  const openCohorts = o.cohorts.filter(c => ['open', 'planned'].includes(c.status));
  return (
    <>
      <PageHead eyebrow="THE NET Incubator" title="Start your business with people who already built theirs"
        lede="A training program for young and new business owners. You learn from DFW business owners who volunteer their time, you get a mentor, and you graduate with a certificate and a network behind you." />
      <section className="section">
        <div className="wrap">
          <ProgramUnderwriter program="incubator" what="The Incubator" />
          <div className="grid g3" data-testid="incubator-how" style={{ marginTop: 14 }}>
            <div className="card" style={{ padding: 20 }}><b>1. Apply</b><p className="small">Tell us your idea or what you've started and what you want to get out of it. No business yet is fine.</p></div>
            <div className="card" style={{ padding: 20 }}><b>2. Train with a cohort</b><p className="small">You join a group that starts together. Member business owners teach the sessions, and a mentor checks off each part of your training with you.</p></div>
            <div className="card" style={{ padding: 20 }}><b>3. Graduate</b><p className="small">Finish every part of the training and show up to the sessions, and you graduate. Your certificate has a number anyone can check, and your page on THE NET shows you're a graduate.</p></div>
          </div>
          <p className="small muted" style={{ marginTop: 16 }} data-testid="incubator-free">Can't afford membership dues yet? Say so on your application. THE NET can let incubator entrepreneurs in for free while they train.</p>

          <h2 style={{ marginTop: 36 }}>Cohorts</h2>
          {o.cohorts.length ? <div className="grid g2">{o.cohorts.map(c => (
            <div key={c.id} className="card" style={{ padding: 20 }} data-testid="incubator-cohort"><b>{c.name}</b> <span className="tag">{COHORT_STATUS[c.status] ?? c.status}</span>
              <div className="small muted" style={{ marginTop: 4 }}>{longDate(c.startsOn)} to {longDate(c.endsOn)}{c.capacity ? ` · ${Math.max(c.capacity - c.enrolled, 0)} of ${c.capacity} seats left` : ''}</div>
              {c.description ? <p className="small" style={{ marginTop: 8 }}>{c.description}</p> : null}
              {c.track.length ? <><div className="small" style={{ marginTop: 8 }}><b>What you'll cover</b></div><ol className="small" style={{ margin: '4px 0 0 18px' }}>{c.track.map((t, i) => <li key={i}>{t}</li>)}</ol></> : null}
              <div className="small muted" style={{ marginTop: 8 }}>To graduate: every training item signed off and at least {c.attendanceRequired}% of sessions attended.</div>
            </div>))}</div>
            : <p className="muted" data-testid="incubator-no-cohort">The first cohort hasn't been scheduled yet. Apply now and you'll be considered for it.</p>}

          <h2 style={{ marginTop: 36 }}>Mentors and trainers</h2>
          {o.mentors.length ? <div className="grid g3">{o.mentors.map(m => (
            <div key={m.id} className="card" style={{ padding: 18 }} data-testid="incubator-mentor"><b>{m.name}</b>{m.business ? <div className="small muted">{m.business}</div> : null}
              <div className="small" style={{ marginTop: 6 }}>{m.expertise.join(', ')}</div></div>))}</div>
            : <p className="muted">Member business owners are signing up to teach and mentor.</p>}
          <div className="card" style={{ padding: 22, marginTop: 16 }} data-testid="incubator-volunteer"><b>Own a business on THE NET? Teach or mentor.</b>
            <p className="small">Give a few hours to someone starting out. The incubator team approves each volunteer and matches you with entrepreneurs.</p>
            <Link className="btn btn-line" href="/portal/incubator?tab=mentor">Volunteer to mentor or teach</Link></div>
          {o.graduates ? <p className="small muted" style={{ marginTop: 12 }} data-testid="incubator-grads">{o.graduates === 1 ? '1 entrepreneur has' : `${o.graduates} entrepreneurs have`} graduated so far.</p> : null}

          <h2 id="apply" style={{ marginTop: 36 }}>Apply</h2>
          {sp.err ? <div className="flash bad" role="alert">{sp.err}</div> : null}
          {me ? <div className="card" style={{ padding: 22 }}><p>You're signed in. Apply from your portal so it's tied to your account.</p><Link className="btn btn-gold" href="/portal/incubator?tab=apply">Apply to the incubator</Link></div> : (
            <form method="post" action="/api/incubator" className="card" style={{ padding: 22, display: 'grid', gap: 12, maxWidth: 640 }} data-testid="incubator-apply">
              <label className="fld"><span>Your name</span><input name="name" required maxLength={80} /></label>
              <label className="fld"><span>Email</span><input name="email" type="email" required /></label>
              <label className="fld"><span>Choose a password</span><input name="password" type="password" required minLength={12} /></label>
              <label className="fld"><span>Where are you</span><select name="stage" required defaultValue="">{[<option key="" value="" disabled>Choose</option>, ...STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)]}</select></label>
              {openCohorts.length ? <label className="fld"><span>Cohort</span><select name="cohortId" defaultValue=""><option value="">The next one</option>{openCohorts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label> : null}
              <label className="fld"><span>Your business or idea</span><textarea name="businessIdea" required minLength={20} maxLength={2000} rows={4} /></label>
              <label className="fld"><span>What you want to get out of the incubator</span><textarea name="goals" required minLength={20} maxLength={2000} rows={3} /></label>
              <label className="small chk"><input type="checkbox" name="needsFreeMembership" /> I can't afford membership dues right now</label>
              <button className="btn btn-gold">Send my application</button>
              <p className="small muted">Already have an account? <Link href="/login?next=/portal/incubator%3Ftab%3Dapply">Log in</Link> and apply from your portal.</p>
            </form>)}
        </div>
      </section>
    </>
  );
}
