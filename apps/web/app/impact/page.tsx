import { Feature, PageHead } from '@/components/Bits';
import { api } from '@/lib/api';
import { money } from '@/lib/format';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Economic impact' };

export default async function Impact() {
  const r = await api<{ stats: any }>('/v1/economic/public-stats', { auth: false });
  const st = r.ok ? r.data.stats : null;
  return (
    <>
      <PageHead eyebrow="THE NET Economic Impact Engine" title="Business generated, counted honestly" lede="When members do business together, both sides confirm it. Estimates are labeled as estimates and never added to completed revenue." />
      <section className="section">
        <div className="wrap grid g3">
          <Feature icon="check" title="Two-party confirmation">A deal counts as completed business only when the referring and receiving members both confirm it, with evidence where needed.</Feature>
          <Feature icon="chart" title="Member-to-Member Revenue">Each member sees the business-to-business revenue they generated with other members and the business they gave, confirmed by both sides, paid or not.</Feature>
          <Feature icon="crest" title="Integrity checks">Duplicates, unusual patterns and corrections are reviewed. History is kept and never deleted.</Feature>
        </div>
        <div className="wrap" style={{ marginTop: 40 }}>
          {st ? (<div className="panel"><h2>Confirmed business between members, {st.from.slice(0, 10)} to {st.to.slice(0, 10)}</h2>
            {st.industries.length ? st.industries.map((i: any) => <div key={i.industry + i.currency} className="row"><span>{i.industry}</span><span>{money(i.confirmedCollectedCents)} from {i.businesses} businesses</span></div>) : <p className="muted">No industry had three or more confirming businesses in this period.</p>}
            <p className="small muted" style={{ marginTop: 12 }}>{st.method}</p></div>)
            : <div className="notice">Network statistics are published here only after they are verified and approved for release. Until then this page shows no totals.</div>}
        </div>
      </section>
    </>
  );
}
