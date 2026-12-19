import Link from 'next/link';
import { PageHead, ApiNotice } from '@/components/Bits';
import { Icon } from '@/components/Icon';
import { api } from '@/lib/api';
import { dateParts, initials, money } from '@/lib/format';
import { pageMeta } from '@/lib/seo';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta('Search', 'Search THE NET by business name, industry, location, hashtag, product and service.', '/search');

type SP = { q?: string; city?: string; industry?: string };
const price = (l: any) => l.pricingMode === 'fixed' && l.priceCents != null ? money(l.priceCents)
  : l.pricingMode === 'range' && l.priceMinCents != null ? `${money(l.priceMinCents)} to ${money(l.priceMaxCents)}` : 'Price on request';

// RR-147 (S25-0204): one public search across member businesses (name, services, industry, location), published products and services,
// and public posts. A word that starts with # searches posts by hashtag. Only what members published for everyone is shown.
import { fullAccess, PREVIEW } from '@/lib/viewer';
import { JoinTeaser } from '@/components/JoinTeaser';

export default async function Search({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const q = (sp.q ?? '').trim().slice(0, 120); const city = (sp.city ?? '').trim().slice(0, 80);
  const ind = sp.industry && /^\d+$/.test(sp.industry) ? sp.industry : '';
  const tag = /^#[\p{L}\p{N}_]{1,59}$/u.test(q) ? q.slice(1).toLowerCase() : '';
  const any = !!(q || city || ind);
  const bq = new URLSearchParams({ limit: '12' }); if (q && !tag) bq.set('q', q); if (city) bq.set('city', city); if (ind) bq.set('industryId', ind);
  const lq = new URLSearchParams({ limit: '12' }); if (q && !tag) lq.set('q', q);
  const pq = new URLSearchParams({ limit: '10' }); if (tag) pq.set('hashtag', tag); else if (q) pq.set('q', q);
  const [full, inds] = await Promise.all([fullAccess(), api<{ industries: any[] }>('/v1/industries', { auth: false })]);
  const [biz, lis, posts] = any ? await Promise.all([
    api<{ businesses: any[]; preview?: { more: boolean } | null }>(`/v1/businesses?${bq}`),
    q && !tag && !city && !ind ? api<{ listings: any[]; preview?: { more: boolean } | null }>(`/v1/listings?${lq}`) : Promise.resolve(null),
    q && !city && !ind ? api<{ posts: any[]; preview?: { more: boolean } | null }>(`/v1/social/feed?${pq}`) : Promise.resolve(null),
  ]) : [null, null, null];
  const top = inds.ok ? inds.data.industries.filter((i: any) => !i.parentId) : [];
  const tags = posts?.ok ? [...new Set(posts.data.posts.flatMap((p: any) => p.hashtags ?? []))].slice(0, 12) as string[] : [];
  return (
    <>
      <PageHead eyebrow="Search" title="Search THE NET" lede="Find member businesses by name, service, industry or location, their products and services, and public posts. Start with # to search posts by hashtag." />
      <section className="section tight">
        <div className="wrap">
          <form className="search" action="/search" role="search" data-testid="site-search">
            <input name="q" defaultValue={q} placeholder="Business, service, product or #hashtag" aria-label="Search for" />
            <input name="city" defaultValue={city} placeholder="City or area" aria-label="Location" style={{ maxWidth: 220 }} />
            <select name="industry" defaultValue={ind} aria-label="Industry" key={ind} style={{ maxWidth: 220 }}>
              <option value="">All industries</option>{top.map((i: any) => <option key={i.id} value={String(i.id)}>{i.name}</option>)}
            </select>
            <button className="btn btn-dark" type="submit"><Icon name="search" size={16} />Search</button>
          </form>
          {!any ? <p className="muted">Type what you need, a city or area, or pick an industry.</p> : null}
          {(city || ind) && q ? <p className="small muted">With a location or industry, the search covers member businesses.</p> : null}

          {biz ? <div data-testid="search-businesses" style={{ marginTop: 24 }}><h2>Member businesses</h2>
            {!biz.ok ? <ApiNotice error={biz} /> : biz.data.businesses.length ? <div className="grid g2">{biz.data.businesses.slice(0, full ? undefined : PREVIEW.members).map((b: any) => (
              <Link key={b.id} href={`/m/${b.slug}`} className="card member" data-testid="search-business">
                <div className="avatar">{initials(b.name)}</div>
                <div style={{ flex: 1, minWidth: 0 }}><b>{b.name}</b><div className="small muted">{[b.city, b.region].filter(Boolean).join(', ')}</div>
                  {b.summary ? <div className="small">{String(b.summary).slice(0, 160)}</div> : null}</div>
              </Link>))}</div>
              : <p className="muted">No member business matches.</p>}
            {biz.ok && biz.data.businesses.length === 12 ? <p><Link href={`/members?${new URLSearchParams({ ...(q && !tag ? { q } : {}), ...(city ? { city } : {}), ...(ind ? { industry: ind } : {}) })}`}>See more in the member directory</Link></p> : null}
          </div> : null}

          {lis ? <div data-testid="search-listings" style={{ marginTop: 24 }}><h2>Products and services</h2>
            {!lis.ok ? <ApiNotice error={lis} /> : lis.data.listings.length ? <div className="grid g3">{lis.data.listings.slice(0, full ? undefined : PREVIEW.listings).map((l: any) => (
              <Link key={l.id} href={`/exchange/ask/${l.id}`} className="card" data-testid="search-listing">
                <b>{l.name}</b><div className="small muted">{l.kind === 'product' ? 'Product' : 'Service'}{l.category ? ` · ${l.category}` : ''}{l.businessName ? ` · ${l.businessName}` : ''}</div>
                <div className="small">{price(l)}</div>
              </Link>))}</div>
              : <p className="muted">No product or service matches.</p>}
          </div> : null}

          {posts ? <div data-testid="search-posts" style={{ marginTop: 24 }}><h2>{tag ? `Posts tagged #${tag}` : 'Posts'}</h2>
            {tags.length ? <div className="chips" aria-label="Hashtags">{tags.map(t => <Link key={t} className="chip" href={`/search?q=${encodeURIComponent('#' + t)}`} data-testid="search-tag">#{t}</Link>)}</div> : null}
            {!posts.ok ? <ApiNotice error={posts} /> : posts.data.posts.length ? posts.data.posts.slice(0, full ? undefined : PREVIEW.posts).map((p: any) => (
              <article key={p.id} className="card" style={{ marginBottom: 12 }} data-testid="search-post">
                <p className="small muted" style={{ margin: 0 }}>{p.business ? (p.business.slug ? <Link href={`/m/${p.business.slug}`}>{p.business.name}</Link> : p.business.name) : p.author.name} · <Link href={`/social/p/${p.id}`}>{dateParts(p.publishedAt).full}</Link></p>
                <p style={{ whiteSpace: 'pre-line' }}>{p.body.length > 400 ? `${p.body.slice(0, 400)}…` : p.body}</p>
              </article>))
              : <p className="muted">No public post matches.</p>}
            {posts.ok && posts.data.posts.length === 10 ? <p><Link href={tag ? `/social?tag=${encodeURIComponent(tag)}` : `/social?q=${encodeURIComponent(q)}`}>See more posts</Link></p> : null}
          </div> : null}
          {!full && any && ((biz?.ok && (biz.data.preview?.more || biz.data.businesses.length > PREVIEW.members)) || (lis?.ok && (lis.data.preview?.more || lis.data.listings.length > PREVIEW.listings)) || (posts?.ok && (posts.data.preview?.more || posts.data.posts.length > PREVIEW.posts)))
            ? <JoinTeaser title="Members see every result">You're seeing the first few. Members search everyone in the network and every post and offer.</JoinTeaser> : null}
        </div>
      </section>
    </>
  );
}
