import Link from 'next/link';
import { api } from '@/lib/api';
import { dateParts, money } from '@/lib/format';
import { Stat } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { human } from '@/components/portal/Kit';

type Reports = {
  taskAging: { bucket: string; n: number }[]; leadSources: { source: string; n: number }[];
  forecast: { currency: string; openDeals: number; openValueCents: number; weightedCents: number }[];
  winRate: number | null; won: number; lost: number; medianFirstResponseHours: number | null;
  retention: { customers: number; repeatCustomers: number; repeatRate: number | null; earlierCustomers: number; retained: number; retentionRate: number | null; lapsed: number;
    lapsedCustomers: { contactId: string; name: string; wins: number; lastWonAt: string }[]; renewals: { renewed: number; notRenewed: number; open: number; renewalRate: number | null } };
  definitions: Record<string, string>;
};
const pct = (v: number | null) => v == null ? 'None yet' : `${v}%`;

/** RR-84 (S25-0450): CRM dashboards for lead conversion, follow-up activity, deal value estimates and customer retention. Owners, managers and finance. */
export async function ReportsTab({ bizId }: { bizId: string }) {
  const r = await api<Reports>(`/v1/crm/${bizId}/reports`);
  if (!r.ok) return r.status === 403 ? <div className="panel"><p>Reports are open to the business owner, managers and finance.</p></div> : <ApiNotice error={r} />;
  const d = r.data; const rt = d.retention;
  const aging = ['0-6 days', '7-29 days', '30+ days'].map(b => [b, d.taskAging.find(x => x.bucket === b)?.n ?? 0] as const);
  return (
    <div data-testid="crm-reports">
      <h2>Lead conversion</h2>
      <div className="grid g3" style={{ marginBottom: 10 }}>
        <Stat n={pct(d.winRate)} label="Win rate" gold /><Stat n={d.won} label="Deals won" /><Stat n={d.lost} label="Deals lost" />
      </div>
      <div className="panel"><h3>Contacts by source</h3>
        {d.leadSources.length ? d.leadSources.map(s => <div key={s.source} className="row"><span>{human(s.source)}</span><b>{s.n}</b></div>) : <p className="muted">No contacts yet.</p>}</div>
      <h2>Follow-up activity</h2>
      <div className="grid g4" style={{ marginBottom: 10 }}>
        {aging.map(([b, n]) => <Stat key={b} n={n} label={`Open tasks, ${b} old`} />)}
        <Stat n={d.medianFirstResponseHours == null ? 'None yet' : `${d.medianFirstResponseHours} h`} label="Median first response" gold />
      </div>
      <h2>Deal value (estimates)</h2>
      <div className="panel">{d.forecast.length ? d.forecast.map(f => <div key={f.currency} className="row"><span>{f.openDeals} open deals ({f.currency.toUpperCase()})</span>
        <span>{money(f.openValueCents, f.currency)} open, {money(f.weightedCents, f.currency)} weighted</span></div>) : <p className="muted">No open deals.</p>}
        <p className="small muted">Estimates from deal values, not money received. Member-to-Member revenue is reported on Numbers.</p></div>
      <h2>Customer retention</h2>
      <div className="grid g4" style={{ marginBottom: 10 }} data-testid="retention">
        <Stat n={rt.customers} label="Customers" /><Stat n={pct(rt.repeatRate)} label={`Repeat customers (${rt.repeatCustomers})`} gold />
        <Stat n={pct(rt.retentionRate)} label={`Bought again within a year (${rt.retained} of ${rt.earlierCustomers})`} /><Stat n={rt.lapsed} label="Lapsed customers" />
      </div>
      <div className="grid g2">
        <div className="panel"><h3>Lapsed customers</h3>
          {rt.lapsedCustomers.length ? rt.lapsedCustomers.map(c => <div key={c.contactId} className="row" data-testid="lapsed-customer"><Link href={`/portal/crm?contact=${c.contactId}`}><b>{c.name}</b></Link>
            <span className="small muted">{c.wins} won {c.wins === 1 ? 'deal' : 'deals'}, last {dateParts(c.lastWonAt).long}</span></div>) : <p className="muted">No lapsed customers.</p>}</div>
        <div className="panel"><h3>Renewals</h3>
          <div className="row"><span>Renewed</span><b>{rt.renewals.renewed}</b></div><div className="row"><span>Not renewed</span><b>{rt.renewals.notRenewed}</b></div>
          <div className="row"><span>Open</span><b>{rt.renewals.open}</b></div><div className="row"><span>Renewal rate</span><b>{pct(rt.renewals.renewalRate)}</b></div>
          <p className="small muted">From deals in the Renewals pipeline.</p></div>
      </div>
      <p className="small">Referral performance is under <Link href="/portal/crm?tab=referral">Referral tracking</Link>.</p>
      <details className="panel"><summary>How each figure is worked out</summary>
        {Object.entries(d.definitions).map(([k, v]) => <p key={k} className="small"><b>{human(k.replace(/([A-Z])/g, '_$1').toLowerCase())}:</b> {v}</p>)}</details>
    </div>
  );
}
