import { Fragment } from 'react';
import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { money } from '@/lib/format';
import { EI_SRC, EI_CLASS, nm } from '@/lib/econ';
import { Stat, Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Flash } from '@/components/portal/Kit';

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

export default async function Numbers({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/numbers');
  if (!biz) return (<><Title>Member-to-Member Revenue</Title><Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }}>Member-to-Member Revenue comes from the business members report doing with each other.</Empty></>);
  const qs = new URLSearchParams({ businessId: biz.id, ...(sp.from ? { from: sp.from } : {}), ...(sp.to ? { to: sp.to } : {}) });
  const [r, log, pub] = await Promise.all([api<any>(`/v1/economic/my-numbers?${qs}`), api<{ entries: any[] }>(`/v1/economic/visibility-log?businessId=${biz.id}`), api<{ stats: any }>('/v1/economic/public-stats', { auth: false })]);
  const usd = (rows: any[] | undefined) => rows?.find((x: any) => x.currency === 'USD') ?? rows?.[0] ?? null;
  const gen = r.ok ? usd(r.data.businessToBusiness?.generated) : null, giv = r.ok ? usd(r.data.businessToBusiness?.given) : null;
  const net = pub.ok && pub.data.stats ? usd(pub.data.stats.businessToBusiness) : null;
  const t = r.ok ? r.data.totals.find((x: any) => x.currency === 'USD') ?? r.data.totals[0] : null;
  return (
    <>
      <Title sub="Business-to-business revenue generated between THE NET member businesses, counted whether or not it has been paid.">Member-to-Member Revenue</Title>
      <form className="search" style={{ marginBottom: 18 }} action="/portal/numbers"><input type="date" name="from" defaultValue={sp.from} aria-label="From" /><input type="date" name="to" defaultValue={sp.to} aria-label="To" /><button className="btn btn-line">Apply</button></form>
      <Flash sp={sp} />
      {!r.ok ? <ApiNotice error={r} /> : (<>
        <h2>Revenue you generated with other members</h2>
        <div className="grid g4" style={{ marginBottom: 20 }}>
          <Stat n={money(gen?.revenueCents ?? 0)} label="Business you sold to other members" gold /><Stat n={money(gen?.confirmedCents ?? 0)} label="Of that, confirmed by the other member" />
          <Stat n={gen?.deals ?? 0} label="Deals" gold /><Stat n={gen?.memberBusinesses ?? 0} label="Member businesses you did business with" />
        </div>
        <h2>Business you gave to other members</h2>
        <div className="grid g4" style={{ marginBottom: 20 }}>
          <Stat n={money(giv?.revenueCents ?? 0)} label="Business other members sold to you" gold /><Stat n={money(giv?.confirmedCents ?? 0)} label="Of that, confirmed" />
          <Stat n={giv?.deals ?? 0} label="Deals" gold /><Stat n={giv?.memberBusinesses ?? 0} label="Member businesses you bought from" />
        </div>
        <h2>All of THE NET</h2>
        {net ? <div className="grid g4" style={{ marginBottom: 20 }}><Stat n={money(net.revenueCents)} label={`Member-to-member revenue, ${pub.ok && pub.data.stats ? `${String(pub.data.stats.from).slice(0, 10)} to ${String(pub.data.stats.to).slice(0, 10)}` : ''}`} gold /><Stat n={net.deals} label="Deals" /><Stat n={net.businesses} label="Member businesses involved" gold /></div>
          : <p className="muted" style={{ marginBottom: 20 }}>The network total appears here after an administrator approves it. Totals involving fewer than three businesses are not shown.</p>}
        <div className="panel" style={{ marginBottom: 28 }}><h2>How it is counted</h2><p className="small">{r.data.businessToBusiness?.rule}</p></div>
      </>)}
      {r.ok && r.data.visibility ? (<><h2>Visibility from other members</h2><Visibility v={r.data.visibility} bizId={biz.id} entries={log.ok ? log.data.entries : []} /></>) : null}
      {!r.ok ? null : !t ? <Empty title="No payments recorded" action={{ href: '/portal/impact?tab=report', label: 'Report business generated' }}>Payment status appears once business is reported for this period.</Empty> : (<>
        <h2>Payment status</h2>
        <div className="grid g4" style={{ marginBottom: 20 }}>
          <Stat n={money(t.collectedCents)} label="Collected, self-reported and confirmed" gold /><Stat n={money(t.confirmedCollectedCents)} label="Collected and confirmed" />
          <Stat n={money(t.networkCollectedCents)} label="Collected from THE NET connections" gold /><Stat n={money(t.contractedCents)} label="Contracted, not yet revenue" />
        </div>
        <div className="grid g4" style={{ marginBottom: 20 }}>
          <Stat n={money(t.pipelineEstimateCents)} label="Pipeline estimate" /><Stat n={money(t.nonCommercialCents)} label="Grants, loans, investment, donations and barter" />
          <Stat n={t.reports} label="Reports" /><Stat n={`${t.confirmedReports} confirmed · ${t.disputed} disputed`} label="Confirmation status" />
        </div>
        <div className="grid g2">
          <div className="panel"><h2>Collected by source</h2>{r.data.bySource.length ? r.data.bySource.map((x: any) => <div key={x.source + x.currency} className="row"><span>{nm(EI_SRC, x.source)}</span><b>{money(x.collectedCents)}</b></div>) : <p className="muted">Not available.</p>}</div>
          <div className="panel"><h2>Collected by type</h2>{r.data.byClass.length ? r.data.byClass.map((x: any) => <div key={x.class + x.currency} className="row"><span>{nm(EI_CLASS, x.class)}{x.commercial ? '' : ' (kept apart from revenue)'}</span><b>{money(x.collectedCents)}</b></div>) : <p className="muted">Not available.</p>}</div>
        </div>
        <div className="panel"><h2>What each number means</h2><div className="kv small">{Object.entries(r.data.definitions).map(([k, v]) => <Fragment key={k}><b>{k.replace(/Cents$/, '').replace(/([A-Z])/g, ' $1').toLowerCase()}</b><span>{String(v)}</span></Fragment>)}</div></div>
      </>)}
    </>
  );
}
