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
  if (!biz) return (<><Title>My Numbers</Title><Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }}>My Numbers comes from the business you report.</Empty></>);
  const qs = new URLSearchParams({ businessId: biz.id, ...(sp.from ? { from: sp.from } : {}), ...(sp.to ? { to: sp.to } : {}) });
  const [r, log] = await Promise.all([api<any>(`/v1/economic/my-numbers?${qs}`), api<{ entries: any[] }>(`/v1/economic/visibility-log?businessId=${biz.id}`)]);
  const t = r.ok ? r.data.totals.find((x: any) => x.currency === 'USD') ?? r.data.totals[0] : null;
  return (
    <>
      <Title sub="Built only from the business you report and the payments you record. Estimates are never counted as revenue.">My Numbers</Title>
      <form className="search" style={{ marginBottom: 18 }} action="/portal/numbers"><input type="date" name="from" defaultValue={sp.from} aria-label="From" /><input type="date" name="to" defaultValue={sp.to} aria-label="To" /><button className="btn btn-line">Apply</button></form>
      <Flash sp={sp} />
      {r.ok && r.data.visibility ? <Visibility v={r.data.visibility} bizId={biz.id} entries={log.ok ? log.data.entries : []} /> : null}
      {!r.ok ? <ApiNotice error={r} /> : !t ? <Empty title="Not available" action={{ href: '/portal/impact?tab=report', label: 'Report business generated' }}>No business has been reported for this period.</Empty> : (<>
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
