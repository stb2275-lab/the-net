import Link from 'next/link';
import { notFound } from 'next/navigation';
import { api, currentUser } from '@/lib/api';
import { dateParts, initials, money } from '@/lib/format';
import { AskBusiness, AskSent } from '@/components/AskBusiness';
import { pageMeta } from '@/lib/seo';
import { ViewBeacon } from '@/components/ViewBeacon';

export const dynamic = 'force-dynamic';
type P = { params: Promise<{ slug: string }>; searchParams?: Promise<{ ad?: string; asked?: string; err?: string }> };

export async function generateMetadata({ params }: P) {
  const { slug } = await params;
  const r = await api<any>(`/v1/spotlight/sponsors/profile/${encodeURIComponent(slug)}`, { auth: false });
  if (!r.ok) return { title: 'Sponsor', robots: { index: false, follow: false } };
  const sp = r.data.sponsor;
  return pageMeta(`${sp.name}, sponsor`, r.data.business?.summary || `${sp.name} sponsors THE NET.`, `/sponsors/${slug}`);
}

const price = (l: any) => l.pricingMode === 'fixed' && l.priceCents != null ? money(l.priceCents)
  : l.pricingMode === 'range' && l.priceMinCents != null ? `${money(l.priceMinCents)} to ${money(l.priceMaxCents)}` : 'Price on request';

export default async function SponsorProfile({ params, searchParams }: P) {
  const { slug } = await params; const sp = (await searchParams) ?? {};
  const ad = sp.ad && /^[0-9a-f-]{36}$/.test(sp.ad) ? sp.ad : undefined;
  if (!/^[a-z0-9-]{3,80}$/.test(slug)) notFound();
  const me = await currentUser();
  const r = await api<any>(`/v1/spotlight/sponsors/profile/${slug}`, { auth: !!me });
  if (!r.ok && r.status === 404) notFound();
  if (!r.ok) return <section className="section"><div className="wrap"><div className="notice">This sponsor profile cannot be loaded right now.</div></div></section>;
  const s = r.data; const b = s.business;
  const [logo, video] = await Promise.all([b.logoAssetId ? api<any>(`/v1/media/${b.logoAssetId}`, { auth: false }) : null, s.introVideoAssetId ? api<any>(`/v1/media/${s.introVideoAssetId}`, { auth: false }) : null]);
  const logoUrl = logo?.ok && logo.data.url ? logo.data.url : null; const videoUrl = video?.ok && video.data.url ? video.data.url : null;
  const c = s.contact ?? {};
  const hasContact = c.personName || c.phone || c.email || c.address;
  return (
    <section className="section" data-testid="sponsor-profile">
      <ViewBeacon kind="sponsor" slug={slug} />
      <div className="wrap profile">
        <div>
          <p className="eyebrow">Sponsor of THE NET · {s.sponsor.tier}</p>
          <h1>{b.name}</h1>
          {b.summary ? <p className="lede">{b.summary}</p> : null}
          {videoUrl ? <div className="panel"><h2>Promotional video</h2><video src={videoUrl} controls preload="metadata" style={{ width: '100%' }} /></div> : null}
          {s.story ? <div className="panel"><h2>Our story</h2><p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{s.story}</p></div> : null}
          <div className="panel" data-testid="sponsor-products"><h2>Products and services</h2>
            {s.listings.length ? s.listings.map((l: any) => <div key={l.id} className="row"><div><b>{l.name}</b>{l.category ? <span className="small muted"> · {l.category}</span> : null}
              {l.description ? <div className="small muted">{l.description}</div> : null}</div><span className="small">{price(l)}</span></div>)
              : b.services ? <p style={{ margin: 0 }}>{b.services}</p> : <p className="muted" style={{ margin: 0 }}>No products or services are listed yet.</p>}
          </div>
          <div className="panel" data-testid="sponsor-offers"><h2>Special offers</h2>
            {s.offers ? (s.offers.length ? s.offers.map((o: any) => <div key={o.id} className="row" style={{ display: 'block' }}><b>{o.title}</b><p className="small" style={{ margin: '4px 0' }}>{o.details}</p>
              <span className="small muted">{o.endsOn ? `Ends ${String(o.endsOn).slice(0, 10)}. ` : ''}<Link href="/portal/offers">Claim in Member Offers</Link></span></div>) : <p className="muted" style={{ margin: 0 }}>No offers right now.</p>)
              : s.offerCount ? <p style={{ margin: 0 }}>{s.offerCount} {s.offerCount === 1 ? 'offer is' : 'offers are'} open to members. <Link href={`/login?next=${encodeURIComponent(`/sponsors/${slug}`)}`}>Sign in to see {s.offerCount === 1 ? 'it' : 'them'}</Link>.</p>
              : <p className="muted" style={{ margin: 0 }}>No offers right now.</p>}
          </div>
          <div className="panel" data-testid="sponsor-events"><h2>Sponsored events</h2>
            {s.events.length ? s.events.map((e: any) => { const d = dateParts(e.startsAt, e.timeZone); return <div key={e.id} className="row"><Link href={`/events/${e.id}`}><b>{e.title}</b></Link><span className="small muted">{d.long} · {d.time}{e.venueName ? ` · ${e.venueName}` : ''}</span></div>; })
              : <p className="muted" style={{ margin: 0 }}>No upcoming sponsored events.</p>}
          </div>
        </div>
        <aside>
          <div className="panel">
            <div className="member" style={{ marginBottom: 16 }}>
              {logoUrl ? <img src={logoUrl} alt={`${b.name} logo`} width={72} height={72} style={{ objectFit: 'contain', borderRadius: 8 }} /> : <div className="avatar lg">{initials(b.name)}</div>}
              <div><h2 style={{ margin: 0 }}>{b.name}</h2><div className="small muted">{[b.city, b.region].filter(Boolean).join(', ')}</div>
                {b.verified ? <span className="tag gold" style={{ marginTop: 8 }}>Verified member</span> : null}</div>
            </div>
            <div data-testid="sponsor-contact">{hasContact ? <>
              {c.personName ? <p style={{ margin: '0 0 4px' }}><b>{c.personName}</b>{c.personTitle ? `, ${c.personTitle}` : ''}</p> : null}
              {c.phone ? <p className="small" style={{ margin: '0 0 4px' }}><a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}>{c.phone}</a></p> : null}
              {c.email ? <p className="small" style={{ margin: '0 0 4px' }}><a href={`mailto:${c.email}`}>{c.email}</a></p> : null}
              {c.address ? <p className="small" style={{ margin: '0 0 4px' }}>{c.address}</p> : null}</>
              : <p className="small muted">Contact details are shared through the sponsor's member page and messages.</p>}</div>
            <div className="contact-grid" data-testid="sponsor-actions">
              {s.buttons.bookingUrl ? <a className="btn btn-gold btn-block" href={s.buttons.bookingUrl} rel="noopener">Book</a> : null}
              {b.website ? <a className="btn btn-dark btn-block" href={b.website} rel="noopener">Visit website</a> : null}
              {s.memberPage ? <Link className="btn btn-line btn-block" href={s.memberPage}>Member page</Link> : null}
              <Link className="btn btn-quiet btn-block" href="/login?next=/portal/database">Message</Link>
            </div>
          </div>
          {me?.businesses.some(x => x.id === b.id) ? null : sp.asked ? <AskSent name={b.name} />
            : <AskBusiness name={b.name} sponsor slug={slug} adId={ad} back={`/sponsors/${slug}${ad ? `?ad=${ad}` : ''}`} done={`/sponsors/${slug}?asked=1`} err={sp.err} />}
          <p className="small"><Link href="/sponsors">All sponsors</Link></p>
        </aside>
      </div>
    </section>
  );
}
