import { Fragment } from 'react';
import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { money } from '@/lib/format';
import { EI_SRC, EI_CLASS, nm } from '@/lib/econ';
import { Stat, Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';

export default async function Numbers({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/numbers');
  if (!biz) return (<><Title>My Numbers</Title><Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }}>My Numbers comes from the business you report.</Empty></>);
  const qs = new URLSearchParams({ businessId: biz.id, ...(sp.from ? { from: sp.from } : {}), ...(sp.to ? { to: sp.to } : {}) });
  const r = await api<any>(`/v1/economic/my-numbers?${qs}`);
  const t = r.ok ? r.data.totals.find((x: any) => x.currency === 'USD') ?? r.data.totals[0] : null;
  return (
    <>
      <Title sub="Built only from the business you report and the payments you record. Estimates are never counted as revenue.">My Numbers</Title>
      <form className="search" style={{ marginBottom: 18 }} action="/portal/numbers"><input type="date" name="from" defaultValue={sp.from} aria-label="From" /><input type="date" name="to" defaultValue={sp.to} aria-label="To" /><button className="btn btn-line">Apply</button></form>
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
