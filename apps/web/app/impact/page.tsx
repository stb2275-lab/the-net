import { Feature, PageHead } from '@/components/Bits';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { pageMeta } from '@/lib/seo';

export const dynamic = 'force-dynamic';

// Steven, 17 December 2026 04:18 UTC: revenue reporting is information only. Add up what members say, no matching or auditing.
const LEDE = 'What members say they made from business with each other, added up as they reported it. Information only.';
export const metadata = pageMeta('Economic impact', LEDE, '/impact');

export default async function Impact() {
  const r = await api<{ network: { amountCents: number | null; reports: number; businesses: number; since: string | null; shownFrom: number } }>('/v1/revenue-reports/network', { auth: false });
  const n = r.ok ? r.data.network : null;
  return (
    <>
      <PageHead eyebrow="THE NET Economic Impact" title="Business members do with each other" lede={LEDE} />
      <section className="section">
        <div className="wrap grid g3">
          <Feature icon="chart" title="Members report it">When a member does business with another member they met in THE NET, they record the amount on their Member-to-Member Revenue page.</Feature>
          <Feature icon="check" title="Added up as entered">Every report counts as the member entered it. Nobody checks or matches it against the other business. It is information, not a verified figure.</Feature>
          <Feature icon="crest" title="Shown once three businesses report">The network total appears once three or more member businesses have reported, so no single business's figures can be worked out.</Feature>
        </div>
        <div className="wrap" style={{ marginTop: 40 }}>
          <div className="panel" data-testid="impact-total"><h2>Reported by members so far</h2>
            {n && n.amountCents != null
              ? <p className="tally-figure">{money(n.amountCents)}</p>
              : <p className="muted">The total opens at {n?.shownFrom ?? 3} reporting businesses. {n ? `${n.businesses} ${n.businesses === 1 ? 'business has' : 'businesses have'} reported so far.` : ''}</p>}
            {n && n.reports ? <p className="small muted">{n.reports} {n.reports === 1 ? 'report' : 'reports'} from {n.businesses} member {n.businesses === 1 ? 'business' : 'businesses'}{n.since ? `, since ${n.since.slice(0, 10)}` : ''}.</p> : null}
          </div>
        </div>
      </section>
    </>
  );
}
