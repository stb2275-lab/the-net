import Link from 'next/link';
import { PageHead, Empty, ApiNotice } from '@/components/Bits';
import { api } from '@/lib/api';
import { dateParts } from '@/lib/format';
import { PostImpressions } from '@/components/PostImpressions';
import { SponsoredSlot } from '@/components/SponsoredSlot';
import { pageMeta } from '@/lib/seo';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta('THE NET Social', 'THE NET Social: posts member businesses published for everyone to see, with links to events, the Event Gallery and member showcases.', '/social');

type Post = { id: string; body: string; hashtags?: string[]; publishedAt: string; author: { name: string }; business: { name: string; slug: string } | null };

// RR-100 (S25-0785): the public social feed. Posts members published for everyone, newest first; members-only posts stay in the portal.
// RR-157 (S25-0202): this is the dedicated page titled THE NET Social, at /social; /feed sends visitors here.
import { fullAccess, PREVIEW } from '@/lib/viewer';
import { JoinTeaser } from '@/components/JoinTeaser';

export default async function TheNetSocial({ searchParams }: { searchParams: Promise<{ q?: string; tag?: string; before?: string }> }) {
  const sp = await searchParams;
  const qs = new URLSearchParams({ limit: '30' });
  if (sp.q) qs.set('q', sp.q.slice(0, 120));
  // RR-147 (S25-0204): posts by hashtag.
  const tag = sp.tag && /^#?[\p{L}\p{N}_]{1,59}$/u.test(sp.tag) ? sp.tag.replace(/^#/, '').toLowerCase() : '';
  if (tag) qs.set('hashtag', tag);
  if (sp.before && !Number.isNaN(Date.parse(sp.before))) qs.set('before', new Date(sp.before).toISOString());
  const [full, r] = await Promise.all([fullAccess(), api<{ posts: Post[]; preview?: { limit: number; more: boolean } | null }>(`/v1/social/feed?${qs}`)]);
  const all = r.ok ? r.data.posts : [];
  const posts = full ? all : all.slice(0, PREVIEW.posts);
  const more = full && posts.length === 30 ? `/social?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(tag ? { tag } : {}), before: posts[posts.length - 1].publishedAt })}` : null;
  return (
    <>
      <PageHead eyebrow="THE NET Social" title="THE NET Social" lede="What member businesses are sharing, open to everyone. No app needed." />
      <section className="section tight">
        <div className="wrap narrow">
          <p className="small" data-testid="social-more">Also on THE NET: <Link href="/events">Events</Link> · <Link href="/media">Event Gallery</Link> · <Link href="/products">Member showcases</Link> · <Link href="/spotlight">Spotlight</Link></p>
          <form className="search" action="/social" role="search" style={{ marginBottom: 24 }}>
            <input name="q" defaultValue={sp.q ?? ''} placeholder="Search posts" aria-label="Search posts" />
            <button className="btn btn-dark" type="submit">Search</button>
          </form>
          {tag ? <p data-testid="feed-tag">Posts tagged <b>#{tag}</b> · <Link href="/social">All posts</Link></p> : null}
          {!r.ok ? <ApiNotice error={r} /> : posts.length ? posts.map(p => (
            <article key={p.id} className="card" style={{ marginBottom: 16 }} data-testid="public-post" data-post-impression={p.id}>
              <p className="small muted" style={{ margin: 0 }}>{p.business ? (p.business.slug ? <Link href={`/m/${p.business.slug}`}>{p.business.name}</Link> : p.business.name) : p.author.name} · <Link href={`/social/p/${p.id}`}>{dateParts(p.publishedAt).full}</Link></p>
              <p style={{ whiteSpace: 'pre-line' }}>{p.body.length > 600 ? `${p.body.slice(0, 600)}…` : p.body}</p>
              {p.hashtags?.length ? <p className="small" style={{ margin: 0 }}>{p.hashtags.map(h => <Link key={h} href={`/social?tag=${encodeURIComponent(h)}`} style={{ marginRight: 8 }} data-testid="post-tag">#{h}</Link>)}</p> : null}
            </article>
          )) : <Empty title={sp.q || tag ? 'No posts match that search' : 'No public posts yet'}>Members publish posts from the member portal.</Empty>}
          {!full && ((r.ok && r.data.preview?.more) || all.length > PREVIEW.posts) ? <JoinTeaser title="There's a lot more going on in here">Members see every post, every win and every ask from businesses across the network, and get to post their own.</JoinTeaser> : null}
          {more ? <Link className="btn btn-line" href={more}>Older posts</Link> : null}
          <PostImpressions />
        </div>
      </section>
      <SponsoredSlot slot="feed" />
    </>
  );
}
