import Link from 'next/link';
import { notFound } from 'next/navigation';
import { api, currentUser } from '@/lib/api';
import { dateParts } from '@/lib/format';
import { Act, Btn, Field, Flash } from '@/components/portal/Kit';
import { PostImpressions } from '@/components/PostImpressions';
import { pageMeta } from '@/lib/seo';

export const dynamic = 'force-dynamic';
type P = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> };
const okId = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

export async function generateMetadata({ params }: P) {
  const { id } = await params;
  if (!okId(id)) return { title: 'Post' };
  const r = await api<any>(`/v1/social/posts/${id}`, { auth: false });
  if (!r.ok) return { title: 'THE NET post', robots: { index: false, follow: false } };
  const m = r.data.meta;
  const base = pageMeta(m.title, m.description ?? '', `/social/p/${id}`, { robots: m.indexable ? undefined : { index: false, follow: false } });
  return { ...base, alternates: { canonical: m.canonical ?? `/social/p/${id}` }, openGraph: { ...base.openGraph, type: 'article' } };
}

// The permalink for a post: notices for mentions and comments, and every post's permalink, open here.
export default async function PostPage({ params, searchParams }: P) {
  const { id } = await params; const sp = await searchParams;
  if (!okId(id)) notFound();
  const me = await currentUser();
  const r = await api<{ post: any; original: any }>(`/v1/social/posts/${id}`, { auth: !!me });
  if (!r.ok && (r.status === 404 || r.status === 403)) notFound();
  if (!r.ok) return <section className="section"><div className="wrap"><div className="notice">This post cannot be loaded right now.</div></div></section>;
  const p = r.data.post;
  if (p.status !== 'published' && p.author.id !== me?.user.id) notFound();
  const c = await api<{ comments: any[] }>(`/v1/social/posts/${id}/comments`, { auth: !!me });
  const back = `/social/p/${id}`;
  const total = p.poll ? p.poll.options.reduce((n: number, o: any) => n + o.votes, 0) : 0;
  const o = r.data.original;
  return (
    <section className="section">
      <div className="wrap" style={{ maxWidth: 760 }}>
        <p className="eyebrow">THE NET community</p>
        <Flash sp={sp as any} />
        <article className="panel" data-testid="post" data-post-impression={p.status === 'published' ? p.id : undefined}>
          <PostImpressions />
          <div className="small muted">{p.author.name}{p.business ? <> · {p.business.slug ? <Link href={`/m/${p.business.slug}`}>{p.business.name}</Link> : p.business.name}</> : null}
            {p.publishedAt ? ` · ${dateParts(p.publishedAt).long}` : ''}{p.category ? ` · ${p.category.name}` : ''}{p.sponsored ? ` · ${p.sponsored.label ?? 'Sponsored'}` : ''}</div>
          {p.body ? <p style={{ whiteSpace: 'pre-wrap', margin: '8px 0' }}>{p.body}</p> : null}
          {o ? <div className="panel" style={{ margin: '8px 0' }}><div className="small muted">{o.author.name}{o.business ? ` · ${o.business.name}` : ''}</div><p style={{ whiteSpace: 'pre-wrap', margin: '6px 0 0' }}>{o.body}</p>
            <Link className="small" href={`/social/p/${o.id}`}>Open the original post</Link></div> : null}
          {p.hashtags.length ? <div className="small">{p.hashtags.map((h: string) => <span key={h} className="tag" style={{ marginRight: 6 }}>#{h}</span>)}</div> : null}
          {p.linkUrl ? <p className="small"><a href={p.linkUrl} rel="noopener nofollow">{p.linkUrl}</a></p> : null}
          {p.eventId ? <p className="small"><Link href={`/events/${p.eventId}`}>Open the event</Link></p> : null}
          {p.poll ? (
            <div data-testid="poll" style={{ margin: '10px 0' }}>
              {p.poll.options.map((x: any) => (
                <div key={x.id} className="row small"><span>{x.label}{p.poll.myVote === x.id ? ' (your vote)' : ''}</span>
                  <span>{x.votes} {x.votes === 1 ? 'vote' : 'votes'}{total ? `, ${Math.round((x.votes / total) * 100)}%` : ''}
                    {me && !p.poll.myVote && p.status === 'published' ? <Act path={`/v1/social/posts/${id}/vote`} back={back} inline><input type="hidden" name="optionId" value={x.id} /><Btn kind="line">Vote</Btn></Act> : null}</span></div>))}
              <div className="small muted">{total} {total === 1 ? 'vote' : 'votes'} in all. Who voted is never shown.</div>
            </div>) : null}
          <div className="small muted" style={{ marginTop: 8 }}>{p.counts.reactions} likes · {p.counts.comments} comments · {p.counts.reposts} reposts</div>
        </article>
        <div className="panel" data-testid="comments"><h2>Comments</h2>
          {!c.ok ? <p className="muted">Comments cannot be loaded right now.</p> : c.data.comments.length ? c.data.comments.map(x => (
            <div key={x.id} className="row" style={{ display: 'block', marginLeft: x.parentId ? 24 : 0 }}><b className="small">{x.author.name}</b> <span className="small muted">{dateParts(x.createdAt).long}</span>
              <p style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap' }}>{x.body ?? <span className="muted">This comment was removed.</span>}</p></div>)) : <p className="muted">No comments yet.</p>}
          {me ? (p.status === 'published' ? <Act path={`/v1/social/posts/${id}/comments`} back={back}><Field label="Add a comment" name="body" type="textarea" rows={3} required /><Btn>Comment</Btn></Act> : null)
            : <p className="small"><Link href={`/login?next=${encodeURIComponent(back)}`}>Sign in to comment</Link></p>}
        </div>
        <p className="small"><Link href={me ? '/portal/feed' : '/'}>{me ? 'Back to the feed' : 'THE NET home'}</Link></p>
      </div>
    </section>
  );
}
