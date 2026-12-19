import Link from 'next/link';
import { api } from '@/lib/api';
import { dateParts, kindLabel } from '@/lib/format';

// RR-100 (PROMPT 23: S25-0771, S25-0772, S25-0774, S25-0775, S25-0777): homepage blocks for directory search, Find Me Someone Like This,
// featured products and services, recent public posts and industry communities. Each block shows only what is published.
// RR-102: each block is its own section so administrators can show, hide, order and rename it.
export function HomeFind({ heading }: { heading: string }) {
  return (
    <section className="section" data-testid="home-find">
      <div className="wrap">
        <div className="eyebrow">Directory</div>
        <h2>{heading}</h2>
        <form className="search" action="/members" role="search" style={{ margin: '16px 0' }}>
          <input name="q" placeholder="What do you need? Try roof, insurance, catering" aria-label="Search the member directory" />
          <button className="btn btn-dark" type="submit">Search</button>
        </form>
        <p className="small">Like a business and want another one like it? <Link href="/like-this">Find me someone like this</Link> shows members who do similar work for similar customers.</p>
      </div>
    </section>
  );
}

export async function HomeProducts({ heading }: { heading: string }) {
  const r = await api<{ listings: { id: string; name: string; kind: string; description: string | null; businessName: string | null; businessSlug: string | null }[] }>('/v1/listings?limit=3', { auth: false });
  const ls = r.ok ? r.data.listings : [];
  if (!ls.length) return null;
  return (
    <section className="section ivory" data-testid="home-products">
      <div className="wrap">
        <div className="head"><div><div className="eyebrow">Business Exchange</div><h2>{heading}</h2></div><Link className="btn btn-line" href="/exchange">See all</Link></div>
        <div className="grid g3">{ls.map(l => (
          <div key={l.id} className="card"><span className="tag">{kindLabel(l.kind)}</span><h3 style={{ marginTop: 12 }}>{l.name}</h3>
            {l.description ? <p className="small muted">{l.description.slice(0, 140)}</p> : null}
            {l.businessSlug ? <Link className="small" href={`/m/${l.businessSlug}`}>{l.businessName}</Link> : null}</div>))}
        </div>
      </div>
    </section>
  );
}

export async function HomePosts({ heading }: { heading: string }) {
  const r = await api<{ posts: { id: string; body: string; publishedAt: string; author: { name: string }; business: { name: string; slug: string } | null }[] }>('/v1/social/feed?limit=3', { auth: false });
  const ps = r.ok ? r.data.posts : [];
  if (!ps.length) return null;
  return (
    <section className="section" data-testid="home-posts">
      <div className="wrap">
        <div className="head"><div><div className="eyebrow">THE NET Social</div><h2>{heading}</h2></div><Link className="btn btn-line" href="/social">The full feed</Link></div>
        <div className="grid g3">{ps.map(p => (
          <Link key={p.id} className="card" href={`/social/p/${p.id}`}><p className="small muted" style={{ margin: 0 }}>{p.business?.name ?? p.author.name} · {dateParts(p.publishedAt).full}</p>
            <p className="small">{p.body.length > 180 ? `${p.body.slice(0, 180)}…` : p.body}</p></Link>))}
        </div>
      </div>
    </section>
  );
}

// RR-122 (PROMPT 23 S25-0778): the newest public success story posts members published. Hidden when there are none.
export async function HomeStories({ heading }: { heading: string }) {
  const r = await api<{ posts: { id: string; body: string; publishedAt: string; author: { name: string }; business: { name: string; slug: string } | null }[] }>('/v1/social/feed?filter=stories&limit=3', { auth: false });
  const ps = r.ok ? r.data.posts : [];
  if (!ps.length) return null;
  return (
    <section className="section ivory" data-testid="home-stories">
      <div className="wrap">
        <div className="head"><div><div className="eyebrow">Wins</div><h2>{heading}</h2></div><Link className="btn btn-line" href="/social">The full feed</Link></div>
        <div className="grid g3">{ps.map(p => (
          <Link key={p.id} className="card" href={`/social/p/${p.id}`} data-testid="home-story"><p className="small muted" style={{ margin: 0 }}>{p.business?.name ?? p.author.name} · {dateParts(p.publishedAt).full}</p>
            <p className="small">{p.body.length > 240 ? `${p.body.slice(0, 240)}…` : p.body}</p></Link>))}
        </div>
      </div>
    </section>
  );
}

export async function HomeCommunities({ heading }: { heading: string }) {
  const r = await api<{ communities: { slug: string; name: string; industries: string[]; members: number }[] }>('/v1/communities/public', { auth: false });
  const cs = r.ok ? r.data.communities.slice(0, 6) : [];
  if (!cs.length) return null;
  return (
    <section className="section ivory" data-testid="home-communities">
      <div className="wrap">
        <div className="head"><div><div className="eyebrow">Industry Communities</div><h2>{heading}</h2></div><Link className="btn btn-line" href="/communities">All communities</Link></div>
        <div className="grid g3">{cs.map(c => (
          <Link key={c.slug} className="card" href="/communities"><h3>{c.name}</h3><p className="small muted" style={{ margin: 0 }}>{c.industries.join(', ')}</p>
            <p className="small">{c.members === 1 ? '1 member' : `${c.members} members`}</p></Link>))}
        </div>
        <p className="small" style={{ marginTop: 16 }}><Link href="/government-bids">Open government bids</Link> · <Link href="/grant-opportunities">Open grant opportunities</Link></p>
      </div>
    </section>
  );
}
