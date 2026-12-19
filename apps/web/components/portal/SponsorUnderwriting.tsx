// RR-197, sponsor plan Section 9 item 6: program underwriting. The office records a term for one sponsor (the Incubator, one Academy
// category or the Tax Credit Workforce program). The program page names the sponsor while the term runs. The sponsor and the office see
// what the program did during the term, counted from THE NET's own records.
import { api } from '@/lib/api';
import { dateParts } from '@/lib/format';
import { ACADEMY_CATS, catName } from '@/lib/academy';
import { Act, Btn, Field, Pick, Tag } from './Kit';

type Term = { id: string; businessId: string; business: string | null; program: string; academyCategory: string | null; startsOn: string; endsOn: string; note: string | null; status: string };
type Report = { program: string; academyCategory: string | null; startsOn: string; endsOn: string; ended: boolean; measures: Record<string, number> };
const PROGRAM: Record<string, string> = { incubator: 'Incubator', academy: 'Academy category', workforce: 'Tax Credit Workforce' };
const MEASURE: Record<string, string> = {
  applications: 'Incubator applications', enrolled: 'Entrepreneurs enrolled', sessionsHeld: 'Training sessions held', graduates: 'Graduates', mentors: 'Approved mentors on the roster now',
  courses: 'Published courses in the category', lessonsCompleted: 'Lessons completed', learners: 'People who completed a lesson', certificates: 'Certificates issued',
  partnersListed: 'Hiring partner organizations listed now', partnersAdded: 'Hiring partner organizations added',
};
const day = (d: string) => dateParts(d + 'T12:00:00Z').long;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
const what = (t: { program: string; academyCategory: string | null }) => t.program === 'academy' && t.academyCategory ? `Academy: ${catName(t.academyCategory)}` : PROGRAM[t.program] ?? t.program;

async function TermReport({ id }: { id: string }) {
  const r = await api<{ report: Report }>(`/v1/spotlight/sponsors/underwritings/${id}/report`);
  if (!r.ok) return null;
  const rep = r.data.report;
  return (
    <div className="small" data-testid="uw-report" style={{ marginTop: 6 }}>
      <div className="muted">{rep.ended ? 'End-of-term report' : 'So far this term'} ({day(rep.startsOn)} to {day(rep.endsOn)}), counted from THE NET records:</div>
      {Object.entries(rep.measures).map(([k, v]) => <div key={k} data-testid="uw-measure">{MEASURE[k] ?? k}: <b>{v}</b></div>)}
    </div>
  );
}

function TermRow({ t, office, back }: { t: Term; office: boolean; back: string }) {
  return (
    <div className="row" style={{ alignItems: 'flex-start', display: 'block' }} data-testid="uw-term">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
        <span><b>{what(t)}</b> · {day(t.startsOn)} to {day(t.endsOn)} <Tag gold={t.status === 'active'}>{t.status === 'active' ? 'Active' : 'Withdrawn'}</Tag></span>
        {office && t.status === 'active' ? <Act path={`/v1/spotlight/sponsors/underwritings/${t.id}/withdraw`} back={back} inline ok="underwritingWithdrawn"><Btn kind="line">Withdraw</Btn></Act> : null}
      </div>
      {t.note ? <div className="small muted">{t.note}</div> : null}
      {t.status === 'active' ? <TermReport id={t.id} /> : null}
    </div>
  );
}

export async function UnderwritingOffice({ biz, back }: { biz: string; back: string }) {
  const r = await api<{ underwritings: Term[] }>('/v1/spotlight/sponsors/underwritings');
  const mine = r.ok ? r.data.underwritings.filter(t => t.businessId === biz) : [];
  return (
    <section className="panel" id="underwriting" data-testid="uw-office" style={{ marginTop: 20 }}>
      <h2>Program underwriting</h2>
      <p className="small muted">Record a term when this sponsor puts its name behind a program. One sponsor per program, or per Academy category, at a time. The price is whatever the office agreed with the sponsor; no money moves here.</p>
      <Act path="/v1/spotlight/sponsors/underwritings" back={back} className="stack" ok="underwritingSaved">
        <input type="hidden" name="businessId" value={biz} />
        <div className="grid g2">
          <Pick label="Program" name="program" required options={[['incubator', 'Incubator'], ['academy', 'Academy category'], ['workforce', 'Tax Credit Workforce']]} />
          <Pick label="Academy category (only for the Academy)" name="academyCategory" options={[['', 'Not the Academy'], ...ACADEMY_CATS]} />
          <Field label="Term starts" name="startsOn" type="date" required defaultValue={today()} />
          <Field label="Term ends" name="endsOn" type="date" required />
        </div>
        <Field label="Note for the office (optional)" name="note" />
        <Btn kind="gold">Record term</Btn>
      </Act>
      <div data-testid="uw-terms" style={{ marginTop: 12 }}>{mine.length ? mine.map(t => <TermRow key={t.id} t={t} office back={back} />) : <p className="small muted">No underwriting terms for this sponsor yet.</p>}</div>
    </section>
  );
}

export async function UnderwritingSide({ businessId, back }: { businessId: string; back: string }) {
  const r = await api<{ underwritings: Term[] }>(`/v1/spotlight/sponsors/underwritings?businessId=${businessId}`);
  if (!r.ok || !r.data.underwritings.length) return null;
  return (
    <section className="panel" data-testid="uw-mine" style={{ marginTop: 20 }}>
      <h2>Programs you underwrite</h2>
      <p className="small muted">The program page names you while each term runs. Here is what the program did, counted from THE NET records.</p>
      {r.data.underwritings.map(t => <TermRow key={t.id} t={t} office={false} back={back} />)}
    </section>
  );
}
