import Link from 'next/link';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { ApiNotice, Empty, PageHead } from '@/components/Bits';
import { SponsoredSlot } from '@/components/SponsoredSlot';
import { pageMeta } from '@/lib/seo';
import { actionLabel } from '@/lib/listing-actions';

// RR-124 (S25-0789, S25-0343): the public Products and Services page. Lists published products and services from member businesses in
// good standing, with search and a products or services choice, and the products page sponsored placement.
export const metadata = pageMeta('Products and Services', 'Products and services offered by THE NET member businesses in Dallas–Fort Worth.', '/products');
export const dynamic = 'force-dynamic';

const GROUPS: Record<string, { label: string; kinds: string }> = {
  all: { label: 'All', kinds: '' },
  products: { label: 'Products', kinds: 'physical,digital,subscription' },
  services: { label: 'Services', kinds: 'service,consultation,custom_quote' },
};
const KIND: Record<string, string> = { physical: 'Product', digital: 'Digital product', subscription: 'Subscription', service: 'Service', consultation: 'Consultation', custom_quote: 'Custom quote' };
const price = (l: any) => l.pricingMode === 'fixed' && l.priceCents != null ? money(l.priceCents, l.currency)
  : l.pricingMode === 'range' && l.priceMinCents != null ? `${money(l.priceMinCents, l.currency)} to ${money(l.priceMaxCents, l.currency)}` : 'Request a quote';

import { fullAccess, PREVIEW } from '@/lib/viewer';
import { JoinTeaser } from '@/components/JoinTeaser';

export default async function Products({ searchParams }: { searchParams: Promise<{ q?: string; show?: string }> }) {
  const sp = await searchParams;
  const show = GROUPS[sp.show ?? ''] ? sp.show! : 'all';
  const qs = new URLSearchParams({ limit: '60' });
  if (sp.q) qs.set('q', sp.q.slice(0, 120));
  if (GROUPS[show]!.kinds) qs.set('kind', GROUPS[show]!.kinds);
  const [full, r] = await Promise.all([fullAccess(), api<{ listings: any[]; preview?: { more: boolean } | null }>(`/v1/listings?${qs}`)]);
  const link = (k: string) => `/products?${new URLSearchParams({ ...(k === 'all' ? {} : { show: k }), ...(sp.q ? { q: sp.q } : {}) })}`;
  return (
    <>
      <PageHead eyebrow="Business Exchange" title="Products and Services" lede="What THE NET member businesses offer. Ask a business about any item, or find others like it." />
      <section className="section tight">
        <div className="wrap">
          <form className="search" action="/products" role="search" style={{ marginBottom: 16 }}>
            {show !== 'all' ? <input type="hidden" name="show" value={show} /> : null}
            <input name="q" defaultValue={sp.q ?? ''} placeholder="Search products and services" aria-label="Search products and services" />
            <button className="btn btn-dark" type="submit">Search</button>
          </form>
          <div className="chips" style={{ marginBottom: 20 }} data-testid="product-groups">
            {Object.entries(GROUPS).map(([k, g]) => <Link key={k} className="chip" aria-current={show === k ? 'true' : undefined} href={link(k)}>{g.label}</Link>)}
          </div>
          {!r.ok ? <ApiNotice error={r} /> : r.data.listings.length ? (
            <div className="grid g3">
              {r.data.listings.slice(0, full ? undefined : PREVIEW.listings).map(l => (
                <div key={l.id} className="card" data-testid="product" data-kind={l.kind}>
                  <span className="tag">{KIND[l.kind] ?? l.kind}</span>
                  <h3 style={{ marginTop: 12 }}>{l.name}</h3>
                  {l.description ? <p className="small muted">{l.description.slice(0, 160)}</p> : null}
                  <div className="row" style={{ borderTop: '1px solid var(--ivory-200)' }}>
                    <b className="serif" style={{ fontSize: 22 }}>{price(l)}</b>
                    {l.businessSlug ? <Link className="small" href={`/m/${l.businessSlug}`}>{l.businessName}</Link> : null}
                  </div>
                  <div className="row" style={{ borderTop: 0 }}><Link className="small" data-testid="listing-action" href={`/exchange/ask/${l.id}`}>{actionLabel(l.primaryAction)}</Link>
                    <Link className="small" href={`/like-this?kind=listing&id=${l.id}`}>Find me someone like this</Link></div>
                </div>
              ))}
            </div>
          ) : null}
          {r.ok && !full && (r.data.preview?.more || r.data.listings.length > PREVIEW.listings) ? <JoinTeaser title="Members see every product and service">This is a small sample. Members browse everything other members offer and put the ones they trust on their own page.</JoinTeaser> : null}
          {r.ok && !r.data.listings.length ? <Empty title={sp.q ? 'Nothing matches that search' : 'No items published here yet'}>Member businesses publish products and services from their storefront in the member portal.</Empty> : null}
        </div>
      </section>
      <SponsoredSlot slot="products" />
    </>
  );
}
