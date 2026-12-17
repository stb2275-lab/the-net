import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { api } from '@/lib/api';
import { portalContext } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn } from '@/components/portal/Kit';

async function post(form: FormData) {
  'use server';
  const body = String(form.get('body') ?? '').trim();
  if (!body) return;
  const businessId = String(form.get('businessId') ?? '') || undefined;
  const categoryId = String(form.get('categoryId') ?? '') || undefined;
  const action = form.get('action') === 'draft' ? 'draft' : 'publish';
  const r = await api<{ id: string; status: string }>('/v1/social/posts', { method: 'POST', body: { kind: 'text', body, visibility: 'members', businessId, categoryId, action } });
  revalidatePath('/portal/feed');
  // RR-54: a refused post says why; a held post says it is waiting for a moderator.
  if (!r.ok) redirect(`/portal/feed?err=${encodeURIComponent(r.message ?? r.error)}`);
  if (r.data.status === 'held_for_review') redirect('/portal/feed?held=1');
  if (action === 'draft') redirect('/portal/feed/manage?status=draft&ok=1');
}

export default async function Feed({ searchParams }: { searchParams: Promise<{ filter?: string; category?: string; err?: string; held?: string; ok?: string }> }) {
  const { me, biz } = await portalContext('/portal/feed');
  const { filter = 'all', category, err, held, ok } = await searchParams;
  const [feed, cats] = await Promise.all([
    api<{ posts: any[] }>(`/v1/social/feed?filter=${encodeURIComponent(filter)}${category ? `&category=${encodeURIComponent(category)}` : ''}&limit=30`),
    api<{ categories: { id: string; key: string; name: string; posts: number }[] }>('/v1/social/categories'),
  ]);
  const categories = cats.ok ? cats.data.categories : [];
  const filters = [['all', 'All'], ['following', 'Following'], ['opportunities', 'Opportunities'], ['events', 'Events'], ['products', 'Products'], ['spotlights', 'Spotlights'], ['trending', 'Trending']];
  return (
    <>
      <Title sub="Posts from members of THE NET.">THE NET Feed</Title>
      {err ? <div className="flash bad" role="alert">{err}</div> : null}
      {ok ? <div className="flash ok">Muted. Undo it any time in Settings, Account, Muted.</div> : null}
      {held ? <div className="flash ok" role="status">Your post is waiting for review. It contains words a moderator reviews before it appears.</div> : null}
      <form action={post} className="panel">
        <label className="small muted" htmlFor="body">Share an update</label>
        <textarea id="body" name="body" rows={3} maxLength={3000} required style={{ width: '100%', marginTop: 6 }} />
        {biz ? <input type="hidden" name="businessId" value={biz.id} /> : null}
        <div style={{ marginTop: 10, display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
          <label className="small muted">Category <select name="categoryId" defaultValue=""><option value="">None</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <span className="btns"><button className="btn btn-line" name="action" value="draft">Save as draft</button><button className="btn btn-gold" name="action" value="publish">Post to members</button></span></div>
      </form>
      <div className="small" style={{ marginTop: 10 }}><Link href="/portal/feed/manage" data-testid="my-posts-link">My posts</Link>: drafts, scheduled posts, edits and removals.</div>
      <div className="chips" style={{ margin: '14px 0' }}>
        {filters.map(([k, l]) => <Link key={k} className="chip" aria-current={filter === k && !category ? 'true' : undefined} href={`/portal/feed?filter=${k}`}>{l}</Link>)}
      </div>
      {categories.length ? <div className="chips" style={{ margin: '0 0 14px' }}>
        {categories.map(c => <Link key={c.key} className="chip" aria-current={category === c.key ? 'true' : undefined} href={`/portal/feed?category=${c.key}`}>{c.name}</Link>)}
      </div> : null}
      {!feed.ok ? <ApiNotice error={feed} /> : feed.data.posts.length ? feed.data.posts.map(p => (
        <article key={p.id} className="panel">
          <div className="small muted">{p.author.name}{p.business ? <> · {p.business.slug ? <Link href={`/m/${p.business.slug}`}>{p.business.name}</Link> : p.business.name}</> : null} · <Link href={`/social/p/${p.id}`}>{dateParts(p.publishedAt).long}</Link>{p.category ? <> · <Link href={`/portal/feed?category=${p.category.key}`}>{p.category.name}</Link></> : null}</div>
          <p style={{ whiteSpace: 'pre-wrap', margin: '8px 0' }}>{p.body}</p>
          {p.hashtags.length ? <div className="small">{p.hashtags.map((h: string) => <span key={h} className="tag" style={{ marginRight: 6 }}>#{h}</span>)}</div> : null}
          <div className="small muted" style={{ marginTop: 8, display: 'flex', justifyContent: 'space-between', gap: 10 }}><span>{p.counts.reactions} likes · {p.counts.comments} comments · {p.counts.reposts} reposts</span>
            <Link href={`/like-this?kind=post&id=${p.id}`}>Find me someone like this</Link></div>
          {p.author.id !== me.user.id ? <div className="btns small" data-testid="mute-actions" style={{ marginTop: 6 }}>
            <Act path="/v1/social/mute" back="/portal/feed" inline><input type="hidden" name="targetType" value="user" /><input type="hidden" name="targetKey" value={p.author.id} /><input type="hidden" name="mute:b" value="true" /><Btn kind="quiet">Mute {p.author.name}</Btn></Act>
            {p.business && !me.businesses.some((b: any) => b.id === p.business.id) ? <Act path="/v1/social/mute" back="/portal/feed" inline><input type="hidden" name="targetType" value="business" /><input type="hidden" name="targetKey" value={p.business.id} /><input type="hidden" name="mute:b" value="true" /><Btn kind="quiet">Mute {p.business.name}</Btn></Act> : null}
          </div> : null}
        </article>
      )) : <Empty title="No posts yet">Be the first member to share an update.</Empty>}
    </>
  );
}
