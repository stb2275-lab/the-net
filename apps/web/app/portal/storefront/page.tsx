import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { money } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Check, Flash, Tag, human } from '@/components/portal/Kit';

const KINDS = ['physical', 'digital', 'service', 'consultation', 'subscription', 'custom_quote'];
const ACTIONS = ['request_quote', 'book_now', 'schedule_consultation', 'request_information'];
const AVAIL = ['available', 'limited', 'preorder', 'unavailable', 'by_appointment'];
const opt = (a: string[]) => a.map(k => [k, human(k)] as [string, string]);
function price(l: any) {
  if (l.pricingMode === 'fixed' && l.priceCents != null) return money(l.priceCents, l.currency);
  if (l.pricingMode === 'range' && l.priceMinCents != null) return `${money(l.priceMinCents, l.currency)} to ${money(l.priceMaxCents, l.currency)}`;
  return 'Request a quote';
}

export default async function Storefront({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/storefront');
  if (!biz) return (<><Title>Storefront</Title><Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }}>Your storefront belongs to your business page.</Empty></>);
  const res = await api<{ listings: any[] }>(`/v1/listings?businessId=${biz.id}&manage=true&limit=60`);
  const edit = sp.id ? await api<any>(`/v1/listings/${sp.id}`) : null;
  const l = edit?.ok ? edit.data.listing ?? edit.data : null;
  const back = sp.id ? `/portal/storefront?id=${sp.id}` : '/portal/storefront';
  // Feature a fellow member's product on my page: the current picks, and a search over other members' published items.
  const fq = typeof sp.fq === 'string' ? sp.fq.slice(0, 120) : '';
  const [feat, found] = await Promise.all([api<{ listings: any[] }>(`/v1/listings/featured-on/${biz.id}`),
    fq ? api<{ listings: any[] }>(`/v1/listings?q=${encodeURIComponent(fq)}&limit=20`) : Promise.resolve(null)]);
  const picked: any[] = feat.ok ? feat.data.listings : []; const pickedIds = picked.map(x => x.id);
  const canFeature = biz.role === 'owner' || biz.role === 'manager';
  return (
    <>
      <Title sub="Products and services shown on your member page. THE NET does not take payments for members or send buyers to outside websites, so buyers request a quote, a booking or information right here." steps={['Add a product or service.', 'Choose whether buyers ask for a quote, book a time or contact you.', 'Requests arrive in Inquiries and Bookings.']}>Storefront</Title>
      <Flash sp={sp} />
      <div className="grid g2">
        <div className="panel"><h2>Your listings</h2>
          {!res.ok ? <ApiNotice error={res} /> : res.data.listings.length ? res.data.listings.map(x => (
            <div key={x.id} className="row"><div><a href={`/portal/storefront?id=${x.id}`}><b>{x.name}</b></a> <Tag gold={x.status === 'published'}>{human(x.status)}</Tag><div className="small muted">{human(x.kind)}{x.category ? ` · ${x.category}` : ''} · {price(x)}</div></div>
              <Act path={`/v1/listings/${x.id}/publish`} back="/portal/storefront" bools={x.status === 'published' ? ['publish'] : []}>{x.status === 'published' ? null : <input type="hidden" name="publish:b" value="true" />}<Btn kind="quiet">{x.status === 'published' ? 'Unpublish' : 'Publish'}</Btn></Act></div>
          )) : <p className="muted">No listings yet. Listings you publish appear on your member page at /m/{biz.slug}.</p>}
        </div>
        <Act path={l ? `/v1/listings/${l.id}` : '/v1/listings'} method={l ? 'PUT' : 'POST'} back={back} next={l ? undefined : '/portal/storefront?id={id}'} className="panel" bools={['featured', 'trackInventory']}>
          <h2>{l ? `Edit ${l.name}` : 'Add a listing'}</h2>{l ? null : <input type="hidden" name="businessId" value={biz.id} />}
          <div className="grid g2"><Field label="Name" name="name" required defaultValue={l?.name} /><Pick label="Type" name="kind" options={opt(KINDS)} required defaultValue={l?.kind} /></div>
          <div className="grid g2"><Field label="Category" name="category" defaultValue={l?.category ?? ''} /><Pick label="Availability" name="availability" options={opt(AVAIL)} required defaultValue={l?.availability ?? 'available'} /></div>
          <Field label="Description" name="description" type="textarea" rows={4} defaultValue={l?.description ?? ''} />
          <div className="grid g3"><Pick label="Pricing" name="pricingMode" options={[['fixed', 'Fixed price'], ['range', 'Price range'], ['request', 'Price on request']]} required defaultValue={l?.pricingMode ?? 'request'} />
            <Field label="Price in dollars" name="priceCents:c" type="number" step="0.01" min={0} defaultValue={l?.priceCents != null ? l.priceCents / 100 : ''} /><Field label="Member price in dollars" name="memberPriceCents:c" type="number" step="0.01" min={0} defaultValue={l?.memberPriceCents != null ? l.memberPriceCents / 100 : ''} /></div>
          <div className="grid g2"><Field label="Range from, dollars" name="priceMinCents:c" type="number" step="0.01" min={0} defaultValue={l?.priceMinCents != null ? l.priceMinCents / 100 : ''} /><Field label="Range to, dollars" name="priceMaxCents:c" type="number" step="0.01" min={0} defaultValue={l?.priceMaxCents != null ? l.priceMaxCents / 100 : ''} /></div>
          <Pick label="Main button" name="primaryAction" options={opt(ACTIONS)} required defaultValue={l?.primaryAction ?? 'request_quote'} />
          <div className="grid g2"><Field label="Service area" name="serviceArea" defaultValue={l?.serviceArea ?? ''} /><Field label="Promotion" name="promoText" defaultValue={l?.promoText ?? ''} /></div>
          <Field label="Terms" name="terms" type="textarea" rows={2} defaultValue={l?.terms ?? ''} /><Field label="Return or cancellation policy" name="returnPolicy" type="textarea" rows={2} defaultValue={l?.returnPolicy ?? ''} />
          <div className="grid g2"><Pick label="Who can see it" name="visibility" options={[['public', 'Everyone'], ['members', 'Members only']]} required defaultValue={l?.visibility ?? 'public'} /><Field label="Inventory on hand" name="inventoryQty:n" type="number" min={0} defaultValue={l?.inventoryQty ?? ''} /></div>
          <div className="btns"><Check label="Feature on my page" name="featured:b" checked={!!l?.featured} /><Check label="Track inventory" name="trackInventory:b" checked={l?.inventoryQty != null} /></div>
          <Btn>{l ? 'Save changes' : 'Add listing'}</Btn>{l ? <a className="small" href="/portal/storefront" style={{ marginLeft: 12 }}>Add a new listing instead</a> : null}</Act>
            </div>
      <div className="panel" id="feature-members" data-testid="feature-members"><h2>Feature a fellow member's product</h2>
        <p className="small muted">Put up to six products or services from other member businesses on your page under From fellow members we recommend. Visitors ask that business about it on THE NET.</p>
        {picked.length ? picked.map(x => <div key={x.id} className="row"><div><b>{x.name}</b><div className="small muted">{x.businessName} · {price(x)}</div></div>
          {canFeature ? <Act path={`/v1/listings/featured-on/${biz.id}`} method="PUT" back="/portal/storefront#feature-members" inline><input type="hidden" name="listingIds:a" value={pickedIds.filter(i => i !== x.id).join(',')} /><Btn kind="quiet">Remove</Btn></Act> : null}</div>)
          : <p className="muted">You are not featuring anyone yet.</p>}
        {canFeature && picked.length < 6 ? <form action="/portal/storefront#feature-members" role="search" className="search" style={{ marginTop: 12 }}><input name="fq" defaultValue={fq} placeholder="Search other members' products and services" aria-label="Search other members' products and services" /><button className="btn btn-dark" type="submit">Search</button></form> : null}
        {found && found.ok ? found.data.listings.filter(x => x.businessId !== biz.id && !pickedIds.includes(x.id)).map(x => <div key={x.id} className="row" data-testid="feature-candidate"><div><b>{x.name}</b><div className="small muted">{x.businessName} · {price(x)}</div></div>
          <Act path={`/v1/listings/featured-on/${biz.id}`} method="PUT" back="/portal/storefront#feature-members" inline><input type="hidden" name="listingIds:a" value={[...pickedIds, x.id].join(',')} /><Btn kind="line">Feature on my page</Btn></Act></div>) : null}
      </div>
    </>
  );
}
