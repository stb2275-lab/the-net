import { api } from '@/lib/api';
import { AdImpressions } from '@/components/AdImpressions';

// RR-124 (S25-0340, S25-0342, S25-0343): approved sponsored placements for one place on the public website, always labeled Sponsored.
// Shows nothing when no placement is running there. Each link goes through /api/ad/<id>, which counts the click.
export async function SponsoredSlot({ slot }: { slot: 'home' | 'feed' | 'events' | 'directory_footer' | 'spotlight' | 'communities' | 'products' }) {
  const r = await api<{ label: string; ads: { id: string; sponsor: string; headline: string; body: string | null }[] }>(`/v1/governance/ads?slot=${slot}`, { auth: false });
  const ads = r.ok ? r.data.ads : [];
  if (!ads.length) return null;
  return (
    <aside className="section tight" aria-label="Sponsored" data-testid="sponsored-slot" data-slot={slot}>
      <div className="wrap">
        <div className="grid g3">{ads.map(a => (
          <a key={a.id} className="card" href={`/api/ad/${a.id}`} rel="sponsored noopener" data-testid="sponsored-ad" data-ad-impression={a.id}>
            <span className="tag gold">Sponsored</span>
            <h3 style={{ marginTop: 10 }}>{a.headline}</h3>
            {a.body ? <p className="small muted" style={{ margin: 0 }}>{a.body}</p> : null}
            <p className="small" style={{ marginBottom: 0 }}>{a.sponsor}</p>
          </a>))}
        </div>
      </div>
      <AdImpressions />
    </aside>
  );
}
