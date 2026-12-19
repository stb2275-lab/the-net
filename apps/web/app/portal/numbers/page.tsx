import { api } from '@/lib/api';
import { portalContext, directory } from '@/lib/portal';
import { money, plural } from '@/lib/format';
import { Stat, Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Flash, Tag } from '@/components/portal/Kit';

function Advisor({ g }: { g: any }) {
  return (
    <section id="growth-advisor" data-testid="growth-advisor" style={{ marginBottom: 28 }}>
      <h2>Growth Advisor</h2>
      <p>{g.summary}</p>
      <div className="grid g2">
        <div className="panel"><h3>What your records show</h3>
          {g.findings.map((f: any) => (
            <div key={f.key} className="advice" data-testid="advice" data-key={f.key} style={{ padding: '10px 0', borderBottom: '1px solid var(--ivory-200)' }}>
              <div className="row small"><b>{f.label}</b>{f.missed ? <Tag gold>Needs attention</Tag> : null}</div>
              <div className="small">{f.finding}</div>
              <div className="small muted">Evidence: {f.evidence}</div>
              {f.action ? <div className="small">{f.link ? <a href={f.link}>{f.action}</a> : f.action}</div> : null}
            </div>))}
        </div>
        <div>
          <div className="panel" data-testid="growth-plan"><h3>Your plan for this week</h3>
            {g.plan.map((d: any) => (<div key={d.day} style={{ marginBottom: 8 }}><b className="small">{d.day}</b>
              {d.items.map((i: any) => <div key={i.action} className="small">{i.link ? <a href={i.link}>{i.action}</a> : i.action} <span className="muted">· {i.why}</span></div>)}</div>))}
          </div>
          <div className="panel" style={{ marginTop: 16 }}><h3>Grow with members</h3>
            <p className="small"><a href="/portal/introductions?tab=ask">Ask for an introduction to a compatible business</a></p>
            <p className="small"><a href="/portal/library">Publish an educational post or guide in the Content Library</a></p>
            <p className="small">{g.monthlyReport ? <a href={`/portal/monthly-reports?id=${g.monthlyReport.id}`}>Open your monthly performance report</a> : <>Your monthly performance report arrives on the first of the month in <a href="/portal/monthly-reports">Monthly Reports</a>.</>}</p>
          </div>
        </div>
      </div>
      <p className="small muted" style={{ marginTop: 10 }}>{g.method}</p>
    </section>
  );
}

function show(m: any) { return m.value == null ? 'Not available' : m.format === 'money' ? money(m.value) : m.format === 'percent' ? `${m.value}%` : Number(m.value).toLocaleString('en-US'); }
function qs(bizId: string, p: any, extra: Record<string, string> = {}) {
  const q = new URLSearchParams({ businessId: bizId, period: p.period, ...(p.period === 'custom' ? { from: p.from, to: p.to } : {}), ...extra });
  return q.toString();
}
function Metrics({ m, rec, ls, bizId, metric }: { m: any; rec: any; ls: any; bizId: string; metric?: string }) {
  const p = m.period;
  const link = (extra: Record<string, string>) => { const q = new URLSearchParams(qs(bizId, p, extra)); q.delete('businessId'); return `/portal/numbers?${q}`; };
  const max = Math.max(1, ...m.chart.map((c: any) => Math.max(c.receivedCents, c.givenCents)));
  const group = (g: string, title: string) => (
    <div className="panel"><h3>{title}</h3>
      {m.metrics.filter((x: any) => x.group === g).map((x: any) => (
        <div key={x.key} data-testid="metric" data-key={x.key} style={{ padding: '8px 0', borderBottom: '1px solid var(--ivory-200)' }}>
          <div className="row small"><b>{x.label}</b><b data-testid="metric-value">{show(x)}</b></div>
          {x.detail ? <div className="small muted">{x.detail}</div> : null}
          <div className="small muted">{x.definition}</div>
          <a className="small" href={link({ metric: x.key }) + '#metric-records'}>See the records</a>
        </div>))}
    </div>);
  return (
    <section id="metrics" data-testid="revenue-metrics" style={{ marginBottom: 28 }}>
      <h2>Your numbers by period</h2>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 10 }} data-testid="periods">
        {m.periods.filter((x: any) => x.key !== 'custom').map((x: any) => (
          <a key={x.key} href={`/portal/numbers?period=${x.key}#metrics`} className={x.key === p.period ? 'btn' : 'btn quiet'} aria-current={x.key === p.period ? 'page' : undefined} style={x.key === p.period ? { background: 'var(--gold-500)', color: '#fff' } : undefined}>{x.label}</a>))}
      </div>
      <form method="get" action="/portal/numbers#metrics" className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 12 }} data-testid="custom-range">
        <input type="hidden" name="period" value="custom" />
        <label className="small">Start date <input type="date" name="from" required defaultValue={p.period === 'custom' ? p.from : ''} /></label>
        <label className="small">End date <input type="date" name="to" required defaultValue={p.period === 'custom' ? p.to : ''} /></label>
        <button className="btn quiet" type="submit">Show custom date range</button>
      </form>
      <p className="small"><b data-testid="period-label">{p.label}</b> · {p.from} to {p.to} · <a href={`/api/revenue-metrics?${qs(bizId, p)}`} data-testid="metrics-csv">Download these numbers as CSV</a></p>
      <div className="grid g2" style={{ marginBottom: 16 }}>{group('financial', 'Financial')}{group('networking', 'Networking')}</div>
      <div data-testid="activity-metrics" style={{ marginBottom: 16 }}>{group('activity', 'Activity')}</div>
      {ls ? (
        <div className="panel" data-testid="lead-sources" style={{ marginBottom: 16 }}><h3>Where your leads came from</h3>
          {ls.sources.length ? (
            <div style={{ overflowX: 'auto' }}><table className="table small"><thead><tr><th>Source</th><th>Leads</th><th>With an opportunity</th><th>Converted</th><th>Conversion</th><th>Won value</th></tr></thead>
              <tbody>{ls.sources.map((x: any) => <tr key={x.source} data-testid="lead-source" data-source={x.source}><td>{x.label}</td><td>{x.leads}</td><td>{x.withOpportunity}</td><td>{x.converted}</td>
                <td>{x.conversionPercent == null ? 'Not available' : `${x.conversionPercent}%`}</td><td>{money(x.wonValueCents)}</td></tr>)}</tbody></table></div>
          ) : <p className="muted">No leads were added in this period.</p>}
          <p className="small muted">{ls.definition}</p>
          <p className="small"><a href={link({ metric: 'crm_leads' }) + '#metric-records'}>See each lead and its result</a> · <a href={`/api/revenue-metrics?${qs(bizId, p, { report: 'lead_sources' })}`} data-testid="lead-sources-csv">Download as CSV</a></p>
        </div>) : null}
      <div className="panel" data-testid="metrics-chart" style={{ marginBottom: 16 }}><h3>Revenue by month, last twelve months to {String(p.to).slice(0, 7)}</h3>
        {m.chart.map((c: any) => (
          <div key={c.month} className="row" style={{ gap: 10 }}><span className="small" style={{ width: 64 }}>{c.month}</span>
            <div style={{ flex: 1 }}>
              <div title="Received" style={{ width: `${(c.receivedCents / max) * 100}%`, background: 'var(--gold-500)', height: 8, borderRadius: 2, marginBottom: 2 }} />
              <div title="Generated for others" style={{ width: `${(c.givenCents / max) * 100}%`, background: 'var(--emerald-700, #1f5c45)', height: 8, borderRadius: 2 }} />
            </div>
            <span className="small" style={{ width: 300, textAlign: 'right' }}>{money(c.receivedCents)} received · {money(c.givenCents)} generated · {c.referralsReceived} referrals</span></div>))}
        <p className="small muted">Gold is revenue you received. Green is revenue other members reported generating with you.</p>
      </div>
      {metric && rec ? (
        <div className="panel" id="metric-records" data-testid="metric-records"><h3>Records behind {m.metrics.find((x: any) => x.key === metric)?.label}</h3>
          {rec.note ? <p className="small muted">{rec.note}</p> : null}
          {rec.columns.length ? (rec.rows.length ? (
            <div style={{ overflowX: 'auto' }}><table className="table small"><thead><tr>{rec.columns.map((c: string) => <th key={c}>{c}</th>)}</tr></thead>
              <tbody>{rec.rows.map((r: any[], i: number) => <tr key={i} data-testid="record-row">{r.map((v, j) => <td key={j}>{typeof v === 'number' && /Amount|Value/.test(rec.columns[j]) ? money(v) : v}</td>)}</tr>)}</tbody></table></div>
          ) : <p className="muted">No records for this period.</p>) : null}
          <p className="small"><a href={`/api/revenue-metrics?${qs(bizId, p, { metric })}`} data-testid="records-csv">Download these records as CSV</a></p>
        </div>) : null}
      <p className="small muted">{m.method}</p>
    </section>);
}

function Visibility({ v, bizId, entries }: { v: any; bizId: string; entries: any[] }) {
  const max = Math.max(1, ...v.reachByWeek.map((w: any) => w.reach));
  return (<>
    <div className="grid g4" style={{ marginBottom: 20 }}>
      <Stat n={v.postsFeaturingYou} label="Posts that featured you" gold /><Stat n={v.peopleReached.toLocaleString('en-US')} label={`People reached, from ${v.reachEntries} posts with reach entered`} />
      <Stat n={v.newFollowers} label="New followers" gold /><Stat n={v.inquiriesLogged} label={`Inquiries logged · ${v.customersLogged} customers`} />
    </div>
    <div className="grid g2" style={{ marginBottom: 20 }}>
      <div className="panel"><h2>Reach by week</h2>{v.reachByWeek.length ? v.reachByWeek.map((w: any) => (
        <div key={w.weekOf} className="row" style={{ gap: 12 }}><span className="small" style={{ width: 96 }}>Week of {w.weekOf}</span>
          <div style={{ flex: 1, background: 'var(--ivory-200)', height: 12, borderRadius: 2 }}><div style={{ width: `${(w.reach / max) * 100}%`, background: 'var(--gold-500)', height: 12, borderRadius: 2 }} /></div>
          <b className="small" style={{ width: 80, textAlign: 'right' }}>{w.reach.toLocaleString('en-US')}</b></div>
      )) : <p className="muted">No shares of your business in the last twelve weeks.</p>}
        <p className="small muted" style={{ marginTop: 10 }}>Reach is the number members entered from the platform on each post. THE NET never estimates it.</p></div>
      <Act path="/v1/economic/visibility-log" back="/portal/numbers" className="panel"><h2>Log an inquiry or customer</h2><input type="hidden" name="businessId" value={bizId} />
        <Pick label="Type" name="kind" options={[['inquiry', 'Inquiry'], ['customer', 'Customer']]} required />
        <div className="grid g2"><Field label="Who" name="who" required /><Field label="Where they came from" name="source" required /></div><Btn>Log it</Btn>
        {entries.slice(0, 6).map(e => <div key={e.id} className="row small"><span>{e.kind === 'customer' ? 'Customer' : 'Inquiry'}: <b>{e.who}</b></span><span className="muted">{e.source} · {e.loggedOn}</span></div>)}
      </Act>
    </div>
  </>);
}

export default async function Numbers({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; period?: string; from?: string; to?: string; metric?: string; fromBiz?: string }> }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/numbers');
  if (!biz) return (<><Title>Member-to-Member Revenue</Title><Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }}>Member-to-Member Revenue adds up the revenue members report from relationships they made in THE NET.</Empty></>);
  const [r, log, dir, econ, adv] = await Promise.all([api<any>(`/v1/revenue-reports?businessId=${biz.id}`), api<{ entries: any[] }>(`/v1/economic/visibility-log?businessId=${biz.id}`), directory(biz.id),
    api<any>(`/v1/economic/my-numbers?businessId=${biz.id}`), api<any>(`/v1/growth-advisor?businessId=${biz.id}`)]);
  // "We did business" on an inquiry opens this form with that member business chosen; the 50-name list may not hold it yet.
  const fromBiz = sp.fromBiz && /^[0-9a-f-]{36}$/.test(sp.fromBiz) ? sp.fromBiz : undefined;
  if (fromBiz && !dir.some(d => d[0] === fromBiz)) { const fb = await api<{ business: { id: string; displayName?: string; name?: string } }>(`/v1/businesses/${fromBiz}`); if (fb.ok) dir.unshift([fromBiz, fb.data.business.displayName ?? fb.data.business.name ?? 'Member business']); }
  const back = '/portal/numbers';
  const PER = ['today', 'week', 'month', 'quarter', 'year', 'lifetime', 'custom'];
  const per = { period: PER.includes(sp.period ?? '') ? sp.period! : 'month', from: sp.from ?? '', to: sp.to ?? '' };
  const mq = qs(biz.id, per);
  const [met, rec, lsrc] = await Promise.all([api<any>(`/v1/revenue-reports/metrics?${mq}`), sp.metric && /^[a-z_]+$/.test(sp.metric) ? api<any>(`/v1/revenue-reports/metrics/records?${mq}&metric=${sp.metric}`) : Promise.resolve(null),
    api<any>(`/v1/revenue-reports/lead-sources?${mq}`)]);
  return (
    <>
      <Title sub="Revenue members report generating from relationships with members they met in THE NET, added up as reported." steps={['When a deal comes from a member you met here, press Add revenue under Report revenue.', 'Enter the amount and the member.', 'It adds to your total and to the network total on the home page.']}>Member-to-Member Revenue</Title>
      <Flash sp={sp} />
      {!r.ok ? <ApiNotice error={r} /> : (<>
        <div className="grid g3" style={{ marginBottom: 20 }}>
          <Stat n={money(r.data.generated.amountCents)} label={`Revenue you reported from ${plural(r.data.generated.businesses, 'member business', 'member businesses')}`} gold />
          <Stat n={money(r.data.given.amountCents)} label={`Revenue ${r.data.given.businesses === 1 ? '1 other member' : `${r.data.given.businesses} other members`} reported from their relationship with you`} />
          <Stat n={r.data.network.amountCents == null ? 'Not shown yet' : money(r.data.network.amountCents)} label={r.data.network.amountCents == null ? 'All of THE NET, shown once three businesses have reported' : `All of THE NET, from ${r.data.network.businesses} reporting businesses`} gold />
        </div>
        <div className="grid g2" style={{ marginBottom: 28 }}>
          <Act path="/v1/revenue-reports" back={back} className="panel" id="report"><h2>Report revenue</h2><input type="hidden" name="businessId" value={biz.id} />
            <Pick label="Member business the relationship came from" name="fromBusinessId" options={dir} required defaultValue={fromBiz} />
            <div className="grid g2"><Field label="Amount, dollars" name="amountCents:c" type="number" min={0.01} step="0.01" required /><Field label="Date" name="earnedOn" type="date" required defaultValue={new Date().toISOString().slice(0, 10)} /></div>
            <Field label="Note, optional" name="note" /><p className="small muted">{r.data.rule}</p><Btn>Add revenue</Btn></Act>
          <div className="panel"><h2>Your reports</h2>{r.data.reports.length ? r.data.reports.map((x: any) => (
            <div key={x.id} className="row small" data-testid="revenue-row"><span><b>{money(x.amountCents)}</b> from {x.fromBusiness.name} · {String(x.earnedOn).slice(0, 10)}{x.note ? ` · ${x.note}` : ''}</span>
              <Act path={`/v1/revenue-reports/${x.id}/delete`} back={back} inline><Btn kind="quiet">Remove</Btn></Act></div>)) : <p className="muted">No revenue reported yet.</p>}</div>
        </div>
      </>)}
      {met.ok ? <Metrics m={met.data} rec={rec && rec.ok ? rec.data : null} ls={lsrc.ok ? lsrc.data : null} bizId={biz.id} metric={sp.metric} /> : sp.period ? <ApiNotice error={met} /> : null}
      {adv.ok ? <Advisor g={adv.data} /> : null}
      {econ.ok && econ.data.visibility ? (<><h2>Visibility from other members</h2><Visibility v={econ.data.visibility} bizId={biz.id} entries={log.ok ? log.data.entries : []} /></>) : null}
    </>
  );
}
