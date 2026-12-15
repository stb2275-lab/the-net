import { revalidatePath } from 'next/cache';
import Link from 'next/link';
import { api } from '@/lib/api';
import { portalContext } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';

async function post(form: FormData) {
  'use server';
  const body = String(form.get('body') ?? '').trim();
  if (!body) return;
  const businessId = String(form.get('businessId') ?? '') || undefined;
  await api('/v1/social/posts', { method: 'POST', body: { kind: 'text', body, visibility: 'members', businessId, action: 'publish' } });
  revalidatePath('/portal/feed');
}

export default async function Feed({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const { biz } = await portalContext('/portal/feed');
  const { filter = 'all' } = await searchParams;
  const feed = await api<{ posts: any[] }>(`/v1/social/feed?filter=${encodeURIComponent(filter)}&limit=30`);
  const filters = [['all', 'All'], ['following', 'Following'], ['opportunities', 'Opportunities'], ['events', 'Events'], ['products', 'Products'], ['spotlights', 'Spotlights'], ['trending', 'Trending']];
  return (
    <>
      <Title sub="Posts from members of THE NET.">THE NET Feed</Title>
      <form action={post} className="panel">
        <label className="small muted" htmlFor="body">Share an update</label>
        <textarea id="body" name="body" rows={3} maxLength={3000} required style={{ width: '100%', marginTop: 6 }} />
        {biz ? <input type="hidden" name="businessId" value={biz.id} /> : null}
        <div style={{ marginTop: 10, display: 'flex', justifyContent: 'flex-end' }}><button className="btn btn-gold">Post to members</button></div>
      </form>
      <div className="chips" style={{ margin: '14px 0' }}>
        {filters.map(([k, l]) => <Link key={k} className="chip" aria-current={filter === k ? 'true' : undefined} href={`/portal/feed?filter=${k}`}>{l}</Link>)}
      </div>
      {!feed.ok ? <ApiNotice error={feed} /> : feed.data.posts.length ? feed.data.posts.map(p => (
        <article key={p.id} className="panel">
          <div className="small muted">{p.author.name}{p.business ? <> · <Link href={`/m/${p.business.slug}`}>{p.business.name}</Link></> : null} · {dateParts(p.publishedAt).long}</div>
          <p style={{ whiteSpace: 'pre-wrap', margin: '8px 0' }}>{p.body}</p>
          {p.hashtags.length ? <div className="small">{p.hashtags.map((h: string) => <span key={h} className="tag" style={{ marginRight: 6 }}>#{h}</span>)}</div> : null}
          <div className="small muted" style={{ marginTop: 8 }}>{p.counts.reactions} likes · {p.counts.comments} comments · {p.counts.reposts} reposts</div>
        </article>
      )) : <Empty title="No posts yet">Be the first member to share an update.</Empty>}
    </>
  );
}
