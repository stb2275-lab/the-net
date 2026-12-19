import Link from 'next/link';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { actionLabel } from '@/lib/listing-actions';

// The storefront on a member's THE NET page (Steven, 19 Dec 2026): the business's own published products and services, and the fellow
// members' items it chose to feature. Each button opens the question form for that item on THE NET; nothing is sold or paid here.
const price = (l: any) => l.pricingMode === 'fixed' && l.priceCents != null ? money(l.priceCents, l.currency)
  : l.pricingMode === 'range' && l.priceMinCents != null ? `${money(l.priceMinCents, l.currency)} to ${money(l.priceMaxCents, l.currency)}` : 'Price on request';

function Item({ l, by }: { l: any; by?: boolean }) {
  return (
    <div className="row" style={{ display: 'block' }} data-testid={by ? 'featured-member-item' : 'storefront-item'}>
      <b>{l.name}</b> <span className="small muted">· {price(l)}</span>
      {by && l.businessSlug ? <div className="small">from <Link href={`/m/${l.businessSlug}`}>{l.businessName}</Link></div> : null}
      {l.description ? <p className="small" style={{ margin: '4px 0' }}>{String(l.description).slice(0, 220)}</p> : null}
      <Link className="small" data-testid="listing-action" href={`/exchange/ask/${l.id}`}>{actionLabel(l.primaryAction)}</Link>
    </div>
  );
}

export async function StorefrontPanel({ businessId, name }: { businessId: string; name: string }) {
  const [own, feat] = await Promise.all([api<{ listings: any[] }>(`/v1/listings?businessId=${businessId}&limit=24`), api<{ listings: any[] }>(`/v1/listings/featured-on/${businessId}`)]);
  const mine = own.ok ? own.data.listings : []; const theirs = feat.ok ? feat.data.listings : [];
  if (!mine.length && !theirs.length) return null;
  return (
    <>
      {mine.length ? <div className="panel" data-testid="storefront"><h2>Products and services</h2>
        {mine.map(l => <Item key={l.id} l={l} />)}
        <p className="small muted">Ask {name} here and they answer you on THE NET. Any purchase is arranged directly with {name}.</p></div> : null}
      {theirs.length ? <div className="panel" data-testid="featured-members"><h2>From fellow members we recommend</h2>
        {theirs.map(l => <Item key={l.id} l={l} by />)}</div> : null}
    </>
  );
}
