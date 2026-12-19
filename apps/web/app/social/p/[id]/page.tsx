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
  // Click test P2-W04: a visitor who opens a members-only post is asked to sign in or join, not told the page does not exist.
  if (!r.ok && (r.status === 404 || r.status === 403) && !me) return <section className="section"><div className="wrap" style={{ maxWidth: 640 }}><div className="panel" data-testid="post-members-only">
    <h1>This post is for members</h1><p>Posts in THE NET Social that a member shared with members only are open to signed-in members.</p>
    <div className="btns"><Link className="btn btn-gold" href={`/login?next=${encodeURIComponent(`/social/p/${id}`)}`}>Sign in</Link><Link className="btn btn-line" href="/join">Join THE NET</Link></div></div></div></section>;
  if (!r.ok && (r.status === 404 || r.status === 403)) notFound();
  if (!r.ok) return <section className="section"><div className="wrap"><div className="notice">This post cannot be loaded right now.</div></div></section>;
  const p = r.data.post;
  if (p.status !== 'published' && p.author.id !== me?.user.id) notFound();
  const c = await api<{ comments: any[] }>(`/v1/social/posts/${id}/comments`, { auth: !!me });
  const back = `/social/p/${id}`;
  const total = p.poll ? p.poll.options.reduce((n: number, o: any) => n + o.votes, 0) : 0;
  const o = r.data.original;
  // RR-142 (C21-0029): a question lists answers, the marked answer first; the member who asked marks another member's answer.
  const q = p.question as null | { answered: boolean; statusLabel: string; answers: number; answerId: string | null };
  const asker = !!me && me.user.id === p.author.id;
  const list = c.ok ? (q?.answerId ? [...c.data.comments.filter(x => x.id === q.answerId), ...c.data.comments.filter(x => x.id !== q.answerId)] : c.data.comments) : [];
  return (
    <section className="section">
      <div className="wrap" style={{ maxWidth: 760 }}>
        <p className="eyebrow">THE NET community</p>
        <Flash sp={sp as any} />
        <article className="panel" data-testid="post" data-post-impression={p.status === 'published' ? p.id : undefined}>
          <PostImpressions />
          <div className="small muted">{p.author.name}{p.business ? <> · {p.business.slug ? <Link href={`/m/${p.business.slug}`}>{p.business.name}</Link> : p.business.name}</> : null}
            {p.publishedAt ? ` · ${dateParts(p.publishedAt).long}` : ''}{p.category ? ` · ${p.category.name}` : ''}{p.sponsored ? ` · ${p.sponsored.label ?? 'Sponsored'}` : ''}</div>
          {q ? <div className="small" data-testid="question-status" style={{ marginTop: 6 }}><span className={`tag${q.answered ? ' gold' : ''}`}>{q.statusLabel}</span> {q.answers} {q.answers === 1 ? 'answer' : 'answers'}</div> : null}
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
        <div className="panel" data-testid="comments" id="answer"><h2>{q ? 'Answers' : 'Comments'}</h2>
          {!c.ok ? <p className="muted">{q ? 'Answers' : 'Comments'} cannot be loaded right now.</p> : list.length ? list.map(x => (
            <div key={x.id} className="row" data-testid={q && !x.parentId ? 'answer' : undefined} data-answer={q && !x.parentId ? (x.body ?? '') : undefined} style={{ display: 'block', marginLeft: x.parentId ? 24 : 0 }}><b className="small">{x.author.name}</b> <span className="small muted">{dateParts(x.createdAt).long}</span>
              {q && x.id === q.answerId ? <> <span className="tag gold" data-testid="marked-answer">Marked as the answer</span></> : null}
              <p style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap' }}>{x.body ?? <span className="muted">This comment was removed.</span>}</p>
              {q && asker && !x.parentId && x.body && x.author.id !== me!.user.id && p.status === 'published' ? <Act path={`/v1/social/posts/${id}/answer`} back={back} inline>
                {x.id === q.answerId ? <><input type="hidden" name="commentId" value="" /><Btn kind="quiet">Take off the mark</Btn></> : <><input type="hidden" name="commentId" value={x.id} /><Btn kind="line">Mark as the answer</Btn></>}</Act> : null}</div>)) : <p className="muted">{q ? 'No answers yet.' : 'No comments yet.'}</p>}
          {me ? (p.status === 'published' ? <Act path={`/v1/social/posts/${id}/comments`} back={back}><Field label={q ? 'Your answer' : 'Add a comment'} name="body" type="textarea" rows={3} required /><Btn>{q ? 'Post answer' : 'Comment'}</Btn></Act> : null)
            : <p className="small"><Link href={`/login?next=${encodeURIComponent(back)}`}>{q ? 'Sign in to answer' : 'Sign in to comment'}</Link></p>}
        </div>
        <p className="small"><Link href={me ? '/portal/feed' : '/'}>{me ? 'Back to the feed' : 'THE NET home'}</Link></p>
      </div>
    </section>
  );
}
