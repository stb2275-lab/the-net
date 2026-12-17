import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Flash, Tag } from '@/components/portal/Kit';

const KIND: Record<string, string> = { member: 'Member', owner: 'Business owner', industry: 'Industry', chapter: 'Chapter', sponsor: 'Sponsor', executive: 'Executive' };
const monthName = (p: string) => new Date(`${p}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

function Report({ r }: { r: any }) {
  return (
    <div className="panel" data-testid="report-view">
      <div className="row" style={{ alignItems: 'baseline' }}><h2 style={{ margin: 0 }}>{r.title}</h2><a className="btn" href={`/api/monthly-report/${r.id}`} data-testid="report-pdf">Download PDF</a></div>
      <p className="small muted">{KIND[r.kind]} report for {monthName(r.period)} · generated {dateParts(r.generatedAt).full}</p>
      {r.sections.map((s: any) => (
        <div key={s.title} style={{ marginTop: 18 }}><h3>{s.title}</h3>
          {s.rows.map((row: [string, string], i: number) => <div key={i} className="row small"><span>{row[0]}</span><b>{row[1]}</b></div>)}
          {s.note ? <p className="small muted">{s.note}</p> : null}</div>))}
      {r.actions?.length ? (<div style={{ marginTop: 18 }}><h3>Recommended actions</h3>{r.actions.map((a: string) => <p key={a} className="small">{a}</p>)}</div>) : null}
      <div style={{ marginTop: 18 }}><h3>Definitions</h3>{r.definitions.map((d: [string, string]) => <p key={d[0]} className="small"><b>{d[0]}.</b> {d[1]}</p>)}
        <p className="small muted">{r.method}</p></div>
    </div>
  );
}

async function Office({ back }: { back: string }) {
  const s = await api<any>('/v1/monthly-reports/admin/setup');
  if (!s.ok) return null;
  const d = s.data;
  return (
    <div className="grid g2" style={{ marginTop: 28 }} data-testid="reports-office">
      <div className="panel"><h2>Build reports</h2>
        <p className="small muted">Reports for last month are built automatically at 6 a.m. on the first of each month and every recipient is notified. You can also build any month now; building again replaces that month's reports.</p>
        <Act path="/v1/monthly-reports/generate" back={back}><Field label="Month" name="period" type="month" required defaultValue={new Date().toISOString().slice(0, 7)} /><Btn>Build reports for this month</Btn></Act>
        {d.generated.length ? d.generated.slice(0, 18).map((g: any) => <div key={g.period + g.kind} className="row small"><span>{monthName(g.period)} · {KIND[g.kind]}</span><b>{g.n}</b></div>) : <p className="muted small">No reports built yet.</p>}
      </div>
      <div className="panel"><h2>Industry leaders</h2>
        <p className="small muted">Industry leaders receive their industry's report. Totals are hidden when fewer than three businesses contributed.</p>
        <Act path="/v1/monthly-reports/admin/industry-leaders" back={back}>
          <Pick label="Industry" name="industryId:n" options={d.industries.map((i: any) => [String(i.id), i.name])} required />
          <Pick label="Leader" name="userId" options={d.people.map((p: any) => [p.id, `${p.name}, ${p.business}`])} required /><Btn>Add leader</Btn></Act>
        {d.leaders.length ? d.leaders.map((l: any) => (
          <div key={l.industryId + l.userId} className="row small"><span>{l.industry}: <b>{l.name}</b></span>
            <Act path="/v1/monthly-reports/admin/industry-leaders" back={back} inline><input type="hidden" name="industryId:n" value={l.industryId} /><input type="hidden" name="userId" value={l.userId} /><input type="hidden" name="remove:b" value="true" /><Btn kind="quiet">Remove</Btn></Act></div>)) : <p className="muted small">No industry leaders named yet.</p>}
        <h2 style={{ marginTop: 22 }}>Sponsor reports</h2>
        <p className="small muted">Turn on reports only for sponsors whose signed agreement includes them.</p>
        {d.sponsors.length ? d.sponsors.map((sp: any) => (
          <div key={sp.id} className="row small"><span>{sp.name} {sp.reportsAuthorized ? <Tag gold>Reports on</Tag> : <Tag>Reports off</Tag>}</span>
            <Act path={`/v1/monthly-reports/admin/sponsors/${sp.id}`} back={back} inline><input type="hidden" name="reportsAuthorized:b" value={sp.reportsAuthorized ? 'false' : 'true'} /><Btn kind="quiet">{sp.reportsAuthorized ? 'Turn off' : 'Turn on'}</Btn></Act></div>)) : <p className="muted small">No approved sponsors yet.</p>}
      </div>
    </div>
  );
}

export default async function MonthlyReports({ searchParams }: { searchParams: Promise<Awaited<SP> & { id?: string }> }) {
  const sp = await searchParams;
  await portalContext('/portal/monthly-reports');
  const back = '/portal/monthly-reports';
  const list = await api<{ reports: any[] }>('/v1/monthly-reports');
  const open = sp.id && /^[0-9a-f-]{36}$/.test(sp.id) ? await api<{ report: any }>(`/v1/monthly-reports/${sp.id}`) : null;
  return (
    <>
      <Title sub="Your monthly reports from THE NET, built from live records on the first of each month. Each report goes only to the people it is about.">Monthly Reports</Title>
      <Flash sp={sp} />
      {!list.ok ? <ApiNotice error={list} /> : (
        <div className="grid g2">
          <div className="panel"><h2>Your reports</h2>
            {list.data.reports.length ? list.data.reports.map(r => (
              <div key={r.id} className="row small" data-testid="report-row"><a href={`${back}?id=${r.id}`}><b>{monthName(r.period)}</b> · {KIND[r.kind]} · {r.subject}</a>
                <a href={`/api/monthly-report/${r.id}`}>PDF</a></div>)) : <Empty title="No reports yet">Your first report arrives on the first of next month once your business membership is in standing.</Empty>}
          </div>
          <div>{open ? (open.ok ? <Report r={open.data.report} /> : <ApiNotice error={open} />) : <div className="panel"><p className="muted">Choose a report to read it here, or download the PDF.</p></div>}</div>
        </div>
      )}
      <Office back={back} />
    </>
  );
}
