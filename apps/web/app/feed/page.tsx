import Link from 'next/link';
import { PageHead, Empty, ApiNotice } from '@/components/Bits';
import { api } from '@/lib/api';
import { dateParts } from '@/lib/format';
import { PostImpressions } from '@/components/PostImpressions';
import { SponsoredSlot } from '@/components/SponsoredSlot';
import { pageMeta } from '@/lib/seo';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta('Social Feed', 'Posts member businesses published for everyone to see.', '/feed');

type Post = { id: string; body: string; publishedAt: string; author: { name: string }; business: { name: string; slug: string } | null };

// RR-100 (S25-0785): the public social feed. Posts members published for everyone, newest first; members-only posts stay in the portal.
export default async function Feed({ searchParams }: { searchParams: Promise<{ q?: string; before?: string }> }) {
  const sp = await searchParams;
  const qs = new URLSearchParams({ limit: '30' });
  if (sp.q) qs.set('q', sp.q.slice(0, 120));
  if (sp.before && !Number.isNaN(Date.parse(sp.before))) qs.set('before', new Date(sp.before).toISOString());
  const r = await api<{ posts: Post[] }>(`/v1/social/feed?${qs}`, { auth: false });
  const posts = r.ok ? r.data.posts : [];
  const more = posts.length === 30 ? `/feed?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), before: posts[posts.length - 1].publishedAt })}` : null;
  return (
    <>
      <PageHead eyebrow="Social Feed" title="What members are sharing" lede="Posts member businesses published for everyone to see." />
      <section className="section tight">
        <div className="wrap narrow">
          <form className="search" action="/feed" role="search" style={{ marginBottom: 24 }}>
            <input name="q" defaultValue={sp.q ?? ''} placeholder="Search posts" aria-label="Search posts" />
            <button className="btn btn-dark" type="submit">Search</button>
          </form>
          {!r.ok ? <ApiNotice error={r} /> : posts.length ? posts.map(p => (
            <article key={p.id} className="card" style={{ marginBottom: 16 }} data-testid="public-post" data-post-impression={p.id}>
              <p className="small muted" style={{ margin: 0 }}>{p.business ? (p.business.slug ? <Link href={`/m/${p.business.slug}`}>{p.business.name}</Link> : p.business.name) : p.author.name} · <Link href={`/social/p/${p.id}`}>{dateParts(p.publishedAt).full}</Link></p>
              <p style={{ whiteSpace: 'pre-line' }}>{p.body.length > 600 ? `${p.body.slice(0, 600)}…` : p.body}</p>
            </article>
          )) : <Empty title={sp.q ? 'No posts match that search' : 'No public posts yet'}>Members publish posts from the member portal.</Empty>}
          {more ? <Link className="btn btn-line" href={more}>Older posts</Link> : null}
          <PostImpressions />
        </div>
      </section>
      <SponsoredSlot slot="feed" />
    </>
  );
}
