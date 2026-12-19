import Link from 'next/link';
import { api } from '@/lib/api';
import { kindLabel, money } from '@/lib/format';
import { ApiNotice, Empty, Feature, PageHead } from '@/components/Bits';
import { pageMeta } from '@/lib/seo';

export const metadata = pageMeta('Business Exchange', 'Products and services from member storefronts, the Business Wanted board and bartering between member businesses.', '/exchange');
export const dynamic = 'force-dynamic';

const price = (l: any) => l.pricingMode === 'fixed' && l.priceCents != null ? money(l.priceCents, l.currency)
  : l.pricingMode === 'range' && l.priceMinCents != null ? `${money(l.priceMinCents, l.currency)} to ${money(l.priceMaxCents, l.currency)}` : 'Request a quote';

import { fullAccess, PREVIEW } from '@/lib/viewer';
import { JoinTeaser } from '@/components/JoinTeaser';

export default async function Exchange({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const sp = await searchParams;
  const full = await fullAccess();
  const r = await api<{ listings: any[]; preview?: { more: boolean } | null }>(`/v1/listings?limit=30${sp.q ? `&q=${encodeURIComponent(sp.q.slice(0, 120))}` : ''}`);
  return (
    <>
      <PageHead eyebrow="Business Exchange" title="Members buy from members" lede="Products and services from member storefronts, the Business Wanted board and bartering between member businesses." />
      <section className="section tight">
        <div className="wrap">
          <div className="grid g3" style={{ marginBottom: 36 }}>
            <Feature icon="store" title="Storefronts">Every member business can publish products, services, packages and member pricing.</Feature>
            <Feature icon="search" title="Business Wanted">Post what your business needs and let members answer with a quote.</Feature>
            <Feature icon="exchange" title="Bartering">Trade services between members with both sides recording the value agreed.</Feature>
          </div>
          <form className="search" action="/exchange" role="search" style={{ marginBottom: 24 }}>
            <input name="q" defaultValue={sp.q ?? ''} placeholder="Search products and services" aria-label="Search products and services" />
            <button className="btn btn-dark" type="submit">Search</button>
          </form>
          {!r.ok ? <ApiNotice error={r} /> : r.data.listings.length ? (
            <div className="grid g3">
              {r.data.listings.slice(0, full ? undefined : PREVIEW.listings).map(l => (
                <div key={l.id} className="card">
                  <span className="tag">{kindLabel(l.kind)}</span>
                  <h3 style={{ marginTop: 12 }}>{l.name}</h3>
                  <p className="small muted">{l.description?.slice(0, 160)}</p>
                  <div className="row" style={{ borderTop: '1px solid var(--ivory-200)' }}>
                    <b className="serif" style={{ fontSize: 22 }}>{price(l)}</b>
                    {l.businessSlug ? <Link className="small" href={`/m/${l.businessSlug}`}>{l.businessName}</Link> : null}
                  </div>
                  <div className="row" style={{ borderTop: 0 }}><Link className="small" href={`/exchange/ask/${l.id}`}>Ask about this</Link>
                    <Link className="small" href={`/like-this?kind=listing&id=${l.id}`}>Find me someone like this</Link></div>
                </div>
              ))}
            </div>
          ) : null}
          {r.ok && !full && (r.data.preview?.more || r.data.listings.length > PREVIEW.listings) ? <JoinTeaser title="Members see every storefront">The full Exchange, the Business Wanted board and trading services with other members are for members.</JoinTeaser> : null}
          {r.ok && !r.data.listings.length ? <Empty title="Storefronts open as members publish them">Member pricing is shown to signed-in active members.</Empty> : null}
        </div>
      </section>
    </>
  );
}
