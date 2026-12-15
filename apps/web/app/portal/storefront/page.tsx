import { api } from '@/lib/api';
import { portalContext } from '@/lib/portal';
import { money } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';

function price(l: any) {
  if (l.pricingMode === 'fixed' && l.priceCents != null) return money(l.priceCents, l.currency);
  if (l.pricingMode === 'range' && l.priceMinCents != null) return `${money(l.priceMinCents, l.currency)} to ${money(l.priceMaxCents, l.currency)}`;
  return 'Request a quote';
}

export default async function Storefront() {
  const { biz } = await portalContext('/portal/storefront');
  if (!biz) return (<><Title>Storefront</Title><Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }}>Your storefront belongs to your business page.</Empty></>);
  const res = await api<{ listings: any[] }>(`/v1/listings?businessId=${biz.id}&limit=60`);
  return (
    <>
      <Title sub="Products and services shown on your member page. Checkout stays off until payment terms are approved.">Storefront</Title>
      <div className="panel">
        {!res.ok ? <ApiNotice error={res} /> : res.data.listings.length ? res.data.listings.map(l => (
          <div key={l.id} className="row"><div><b>{l.name}</b><div className="small muted">{l.kind} · {l.status}{l.category ? ` · ${l.category}` : ''}</div></div><span>{price(l)}</span></div>
        )) : <Empty title="No listings yet">Listings you add appear on your member page at /m/{biz.slug}.</Empty>}
      </div>
    </>
  );
}
