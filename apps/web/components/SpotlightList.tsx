import Link from 'next/link';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { ViewBeacon } from '@/components/ViewBeacon';

type Item = { id: string; name: string; priceCents: number | null; pricingMode: string };
type Story = { id: string; month: string; headline: string; story: string; videoUrl: string | null; coverUrl: string | null; status: string; products: Item[]; services: Item[]; business: { name: string; slug: string } };
const monthName = (m: string) => new Date(`${m.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const price = (i: Item) => i.pricingMode === 'fixed' && i.priceCents != null ? ` · ${money(i.priceCents)}` : '';

function Feature({ x, home }: { x: Story; home: boolean }) {
  return (
    <article className="panel" data-testid="spotlight-feature">
      <ViewBeacon kind="spotlight" featureId={x.id} />
      {x.coverUrl ? <img src={x.coverUrl} alt={`${x.business.name}, Spotlight of the Month`} style={{ width: '100%', maxHeight: 360, objectFit: 'cover', borderRadius: 4, marginBottom: 12 }} /> : null}
      <div className="eyebrow">{monthName(x.month)} · {x.business.name}</div>
      <h2>{x.headline}</h2>
      <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{home ? x.story.slice(0, 280) + (x.story.length > 280 ? '…' : '') : x.story}</p>
      {!home && (x.products.length || x.services.length) ? <div className="grid g2" style={{ marginBottom: 12 }}>
        {x.products.length ? <div><h3>Featured products</h3>{x.products.map(i => <div key={i.id} className="small">{i.name}{price(i)}</div>)}</div> : null}
        {x.services.length ? <div><h3>Featured services</h3>{x.services.map(i => <div key={i.id} className="small">{i.name}{price(i)}</div>)}</div> : null}
      </div> : null}
      <div className="actions"><Link className="btn" href={'/m/' + encodeURIComponent(x.business.slug)}>Meet {x.business.name}</Link>
        <Link className="btn" href={'/spotlight/ask/' + x.id} data-testid="spotlight-ask">Ask {x.business.name} a question</Link>
        <Link className="btn" href={'/like-this?kind=spotlight&id=' + x.id}>Find me someone like this</Link>
        {home ? <Link className="btn" href="/spotlight">Read all stories</Link> : x.videoUrl?.startsWith('https://') && <a href={x.videoUrl}>Watch the interview</a>}</div>
    </article>
  );
}

export async function SpotlightList({ home = false, heading = 'Spotlight of the Month' }: { home?: boolean; heading?: string }) {
  const [cur, hist] = await Promise.all([api<{ features: Story[] }>('/v1/spotlight/features?limit=' + (home ? 1 : 6), { auth: false }), home ? Promise.resolve(null) : api<{ features: Story[] }>('/v1/spotlight/features/history?limit=60', { auth: false })]);
  const rows = cur.ok ? cur.data.features : [];
  if (home && !rows.length) return null;
  const past = hist && hist.ok ? hist.data.features.filter(h => !rows.some(r => r.id === h.id)) : [];
  return <section className="section"><div className="wrap">
    {home && <h2>{heading}</h2>}
    {!cur.ok ? <p>Spotlights are temporarily unavailable.</p> : !rows.length ? <p>No spotlight is running right now.</p> : rows.map(x => <Feature key={x.id} x={x} home={home} />)}
    {!home ? <div data-testid="spotlight-history" style={{ marginTop: 32 }}><h2>Spotlight History</h2>
      {past.length ? past.map(x => <div key={x.id} className="row" data-testid="history-row"><span><b>{monthName(x.month)}</b> · {x.business.name} · {x.headline}</span><Link href={'/m/' + encodeURIComponent(x.business.slug)}>Meet {x.business.name}</Link></div>) : <p className="muted">Past spotlights will be listed here.</p>}
    </div> : null}
  </div></section>;
}
