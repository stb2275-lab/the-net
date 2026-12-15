import { Feature, PageHead } from '@/components/Bits';

export const metadata = { title: 'Economic impact' };

export default function Impact() {
  return (
    <>
      <PageHead eyebrow="THE NET Economic Impact Engine" title="Business generated, counted honestly" lede="When members do business together, both sides confirm it. Estimates are labeled as estimates and never added to completed revenue." />
      <section className="section">
        <div className="wrap grid g3">
          <Feature icon="check" title="Two-party confirmation">A deal counts as completed business only when the referring and receiving members both confirm it, with evidence where needed.</Feature>
          <Feature icon="chart" title="My Numbers">Each member sees referrals given and received, business generated, membership return on investment and growth over time.</Feature>
          <Feature icon="crest" title="Integrity checks">Duplicates, unusual patterns and corrections are reviewed. History is kept and never deleted.</Feature>
        </div>
        <div className="wrap" style={{ marginTop: 40 }}>
          <div className="notice">Network statistics are published here only after they are verified and approved for release. Until then this page shows no totals.</div>
        </div>
      </section>
    </>
  );
}
