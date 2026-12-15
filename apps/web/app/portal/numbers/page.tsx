import { api } from '@/lib/api';
import { portalContext } from '@/lib/portal';
import { money } from '@/lib/format';
import { Stat, Title } from '@/components/portal/Title';
import { ApiNotice, Empty, ModuleStatus } from '@/components/Bits';

export default async function Numbers() {
  const { biz } = await portalContext('/portal/numbers');
  if (!biz) return (<><Title>My Numbers</Title><Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }} /></>);
  const r = await api<any>(`/v1/crm/${biz.id}/reports`);
  return (
    <>
      <Title sub="Verified results and pipeline estimates are kept apart. Estimates are never counted as revenue.">My Numbers</Title>
      <ModuleStatus name="Economic Impact Engine" detail="Reported business, two-party confirmation and verified totals are scheduled in Phase 3. Until then no completed revenue is shown." />
      {!r.ok ? <ApiNotice error={r} /> : (
        <>
          <h2 style={{ marginTop: 10 }}>Pipeline estimates from your CRM</h2>
          <div className="grid g4" style={{ marginBottom: 20 }}>
            <Stat n={r.data.forecast.reduce((s: number, f: any) => s + f.openDeals, 0)} label="Open deals" />
            <Stat n={r.data.forecast.length ? r.data.forecast.map((f: any) => money(f.weightedCents, f.currency)).join(' · ') : money(0)} label="Weighted forecast (estimate)" gold />
            <Stat n={r.data.winRate == null ? 'Not yet' : `${r.data.winRate}%`} label={`Win rate (${r.data.won} won, ${r.data.lost} lost)`} />
            <Stat n={r.data.medianFirstResponseHours == null ? 'Not yet' : `${r.data.medianFirstResponseHours} h`} label="Median first response" gold />
          </div>
          <div className="grid g2">
            <div className="panel"><h2>Lead sources</h2>{r.data.leadSources.length ? r.data.leadSources.map((s: any) => <div key={s.source} className="row"><span>{s.source}</span><b>{s.n}</b></div>) : <p className="muted">No contacts yet.</p>}</div>
            <div className="panel"><h2>Task aging</h2>{r.data.taskAging.length ? r.data.taskAging.map((s: any) => <div key={s.bucket} className="row"><span>{s.bucket}</span><b>{s.n}</b></div>) : <p className="muted">No open tasks.</p>}</div>
          </div>
          <div className="panel small muted">{Object.values(r.data.definitions as Record<string, string>).map(d => <p key={d} style={{ margin: '4px 0' }}>{d}</p>)}</div>
        </>
      )}
    </>
  );
}
