import { api } from '@/lib/api';
import { portalContext, directory } from '@/lib/portal';
import { money } from '@/lib/format';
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

export default async function Numbers({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/numbers');
  if (!biz) return (<><Title>Member-to-Member Revenue</Title><Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }}>Member-to-Member Revenue adds up the revenue members report from relationships they made in THE NET.</Empty></>);
  const [r, log, dir, econ, adv] = await Promise.all([api<any>(`/v1/revenue-reports?businessId=${biz.id}`), api<{ entries: any[] }>(`/v1/economic/visibility-log?businessId=${biz.id}`), directory(biz.id),
    api<any>(`/v1/economic/my-numbers?businessId=${biz.id}`), api<any>(`/v1/growth-advisor?businessId=${biz.id}`)]);
  const back = '/portal/numbers';
  return (
    <>
      <Title sub="Revenue members report generating from relationships with members they met in THE NET, added up as reported.">Member-to-Member Revenue</Title>
      <Flash sp={sp} />
      {!r.ok ? <ApiNotice error={r} /> : (<>
        <div className="grid g3" style={{ marginBottom: 20 }}>
          <Stat n={money(r.data.generated.amountCents)} label={`Revenue you reported from ${r.data.generated.businesses} member businesses`} gold />
          <Stat n={money(r.data.given.amountCents)} label={`Revenue ${r.data.given.businesses} other members reported from their relationship with you`} />
          <Stat n={r.data.network.amountCents == null ? 'Not shown yet' : money(r.data.network.amountCents)} label={r.data.network.amountCents == null ? 'All of THE NET, shown once three businesses have reported' : `All of THE NET, from ${r.data.network.businesses} reporting businesses`} gold />
        </div>
        <div className="grid g2" style={{ marginBottom: 28 }}>
          <Act path="/v1/revenue-reports" back={back} className="panel"><h2>Report revenue</h2><input type="hidden" name="businessId" value={biz.id} />
            <Pick label="Member business the relationship came from" name="fromBusinessId" options={dir} required />
            <div className="grid g2"><Field label="Amount, dollars" name="amountCents:c" type="number" min={0.01} step="0.01" required /><Field label="Date" name="earnedOn" type="date" required defaultValue={new Date().toISOString().slice(0, 10)} /></div>
            <Field label="Note, optional" name="note" /><p className="small muted">{r.data.rule}</p><Btn>Add revenue</Btn></Act>
          <div className="panel"><h2>Your reports</h2>{r.data.reports.length ? r.data.reports.map((x: any) => (
            <div key={x.id} className="row small" data-testid="revenue-row"><span><b>{money(x.amountCents)}</b> from {x.fromBusiness.name} · {String(x.earnedOn).slice(0, 10)}{x.note ? ` · ${x.note}` : ''}</span>
              <Act path={`/v1/revenue-reports/${x.id}/delete`} back={back} inline><Btn kind="quiet">Remove</Btn></Act></div>)) : <p className="muted">No revenue reported yet.</p>}</div>
        </div>
      </>)}
      {adv.ok ? <Advisor g={adv.data} /> : null}
      {econ.ok && econ.data.visibility ? (<><h2>Visibility from other members</h2><Visibility v={econ.data.visibility} bizId={biz.id} entries={log.ok ? log.data.entries : []} /></>) : null}
    </>
  );
}
