import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { api } from '@/lib/api';
import { portalContext } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn } from '@/components/portal/Kit';
import { centralToIso } from '@/lib/central-time';
import { PostImpressions } from '@/components/PostImpressions';

// RR-72: the post types members can write here; photo and video types need an upload, which needs a storage service that is not active yet.
const KINDS: [string, string][] = [['text', 'Update'], ['announcement', 'Announcement'], ['success_story', 'Success story'], ['opportunity', 'Business opportunity'], ['collaboration', 'Collaboration'],
  ['referral_request', 'Referral request'], ['promotion', 'Promotion'], ['education', 'Tip or lesson'], ['job', 'Job opening'], ['community', 'Community'], ['poll', 'Poll'], ['question', 'Question']];

async function post(form: FormData) {
  'use server';
  const body = String(form.get('body') ?? '').trim();
  const kind = KINDS.some(([k]) => k === form.get('kind')) ? String(form.get('kind')) : 'text';
  const pollOptions = form.getAll('pollOptions').map(v => String(v).trim()).filter(Boolean);
  if (!body && kind !== 'poll') redirect('/portal/feed?err=' + encodeURIComponent('Write something to post.'));
  const businessId = String(form.get('businessId') ?? '') || undefined;
  const categoryId = String(form.get('categoryId') ?? '') || undefined;
  const visibility = form.get('visibility') === 'public' ? 'public' : 'members';
  const locale = form.get('locale') === 'es' ? 'es' : 'en';
  const linkUrl = String(form.get('linkUrl') ?? '').trim() || undefined;
  const action = form.get('action') === 'draft' ? 'draft' : form.get('action') === 'schedule' ? 'schedule' : 'publish';
  const when = String(form.get('scheduledAt') ?? '').trim();
  if (action === 'schedule' && !when) redirect('/portal/feed?err=' + encodeURIComponent('Choose the date and time to publish, in Central time.'));
  if (kind === 'poll' && pollOptions.length < 2) redirect('/portal/feed?err=' + encodeURIComponent('A poll needs at least two choices.'));
  const r = await api<{ id: string; status: string }>('/v1/social/posts', { method: 'POST', body: { kind, body, visibility, locale, businessId, categoryId, linkUrl, action,
    scheduledAt: action === 'schedule' ? centralToIso(when) : undefined, pollOptions: kind === 'poll' ? pollOptions : undefined } });
  revalidatePath('/portal/feed');
  // RR-54: a refused post says why; a held post says it is waiting for a moderator.
  if (!r.ok) redirect(`/portal/feed?err=${encodeURIComponent(r.message ?? r.error)}`);
  if (r.data.status === 'held_for_review') redirect('/portal/feed?held=1');
  if (action === 'draft') redirect('/portal/feed/manage?status=draft&ok=1');
  if (action === 'schedule') redirect('/portal/feed/manage?status=scheduled&ok=1');
}

export default async function Feed({ searchParams }: { searchParams: Promise<{ filter?: string; category?: string; err?: string; held?: string; ok?: string; answered?: string; ask?: string; pin?: string }> }) {
  const { me, biz } = await portalContext('/portal/feed');
  const { filter = 'all', category, err, held, ok, ask, answered: an, pin } = await searchParams;
  const answered = (['waiting', 'answered'] as const).find(x => x === an) ?? 'all';
  const [feed, cats] = await Promise.all([
    api<{ posts: any[]; pinned?: any[]; canPin?: boolean; questionCounts?: { all: number; waiting: number; answered: number } }>(`/v1/social/feed?filter=${encodeURIComponent(filter)}${category ? `&category=${encodeURIComponent(category)}` : ''}${filter === 'questions' ? `&answered=${answered}` : ''}&limit=30`),
    api<{ categories: { id: string; key: string; name: string; posts: number }[] }>('/v1/social/categories'),
  ]);
  const categories = cats.ok ? cats.data.categories : [];
  const canPin = feed.ok && !!feed.data.canPin;
  const card = (p: any) => (
        <article key={p.id} className="panel" data-post-impression={p.id} data-pinned={p.pinned ? '1' : undefined}>
          {p.pinned ? <div className="small" data-testid="pinned-label"><span className="tag gold">Pinned announcement</span>{p.pinned.until ? ` until ${dateParts(p.pinned.until + 'T12:00:00Z').full}` : ''}</div> : null}
          <div className="small muted">{p.author.name}{p.business ? <> · {p.business.slug ? <Link href={`/m/${p.business.slug}`}>{p.business.name}</Link> : p.business.name}</> : null} · <Link href={`/social/p/${p.id}`}>{dateParts(p.publishedAt).long}</Link>{p.category ? <> · <Link href={`/portal/feed?category=${p.category.key}`}>{p.category.name}</Link></> : null}</div>
          {p.question ? <div className="small" data-testid="question-status" style={{ marginTop: 6 }}><span className={`tag${p.question.answered ? ' gold' : ''}`}>{p.question.statusLabel}</span> {p.question.answers} {p.question.answers === 1 ? 'answer' : 'answers'}</div> : null}
          <p style={{ whiteSpace: 'pre-wrap', margin: '8px 0' }}>{p.body}</p>
          {p.question ? <p className="small"><Link className="btn btn-line" href={`/social/p/${p.id}#answer`}>Answer</Link></p> : null}
          {p.hashtags.length ? <div className="small">{p.hashtags.map((h: string) => <span key={h} className="tag" style={{ marginRight: 6 }}>#{h}</span>)}</div> : null}
          <div className="small muted" style={{ marginTop: 8, display: 'flex', justifyContent: 'space-between', gap: 10 }}><span>{p.counts.reactions} likes · {p.counts.comments} comments · {p.counts.reposts} reposts</span>
            <Link href={`/like-this?kind=post&id=${p.id}`}>Find me someone like this</Link></div>
          {p.author.id !== me.user.id ? <div className="btns small" data-testid="mute-actions" style={{ marginTop: 6 }}>
            <Act path="/v1/social/mute" back="/portal/feed" inline><input type="hidden" name="targetType" value="user" /><input type="hidden" name="targetKey" value={p.author.id} /><input type="hidden" name="mute:b" value="true" /><Btn kind="quiet">Mute {p.author.name}</Btn></Act>
            {p.business && !me.businesses.some((b: any) => b.id === p.business.id) ? <Act path="/v1/social/mute" back="/portal/feed" inline><input type="hidden" name="targetType" value="business" /><input type="hidden" name="targetKey" value={p.business.id} /><input type="hidden" name="mute:b" value="true" /><Btn kind="quiet">Mute {p.business.name}</Btn></Act> : null}
          </div> : null}
          {canPin ? <div className="btns small" data-testid="pin-actions" style={{ marginTop: 6 }}>{p.pinned
            ? <Act path={`/v1/social/posts/${p.id}/pin`} back="/portal/feed?pin=1" inline><input type="hidden" name="pinned:b" value="false" /><Btn kind="quiet">Unpin</Btn></Act>
            : <Act path={`/v1/social/posts/${p.id}/pin`} back="/portal/feed?pin=1" inline><input type="hidden" name="pinned:b" value="true" /><label className="small">Last day (optional) <input type="date" name="until" /></label> <Btn kind="line">Pin to the top</Btn></Act>}</div> : null}
        </article>
      );

  const filters = [['all', 'All'], ['following', 'Following'], ['opportunities', 'Opportunities'], ['events', 'Events'], ['questions', 'Questions and answers'], ['products', 'Products'], ['spotlights', 'Spotlights'], ['stories', 'Success stories'], ['trending', 'Trending']];
  return (
    <>
      <Title sub="Share news, offers and wins with the whole network. Members can like, comment and repost." steps={['Write a post or choose a type such as Promotion or Success story.', 'Choose who sees it.', 'Post now or schedule it.']}>THE NET Feed</Title>
      {err ? <div className="flash bad" role="alert">{err}</div> : null}
      {ok ? <div className="flash ok">{pin ? 'Saved. Pinned posts show at the top of the feed for every member.' : 'Muted. Undo it any time in Settings, Account, Muted.'}</div> : null}
      {held ? <div className="flash ok" role="status">Your post is waiting for review. It contains words a moderator reviews before it appears.</div> : null}
      <form action={post} className="panel" data-testid="composer" id="composer">
        <label className="small muted" htmlFor="body">Share an update</label>
        <textarea id="body" name="body" rows={3} maxLength={3000} style={{ width: '100%', marginTop: 6 }} />
        {biz ? <input type="hidden" name="businessId" value={biz.id} /> : null}
        <div className="grid g4" style={{ marginTop: 10 }}>
          <label className="fld"><span>Post type</span><select key={ask ? 'ask' : 'post'} name="kind" defaultValue={ask ? 'question' : 'text'}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="fld"><span>Who sees it</span><select name="visibility" defaultValue="members"><option value="members">Members</option><option value="public">Everyone, on the public website</option></select></label>
          <label className="fld"><span>Category</span><select name="categoryId" defaultValue=""><option value="">None</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label className="fld"><span>Language</span><select name="locale" defaultValue="en"><option value="en">English</option><option value="es">Spanish</option></select></label>
        </div>
        <details style={{ marginTop: 8 }}><summary className="small">Add a link, poll choices or a scheduled time</summary>
          <label className="fld"><span>Article or video link (https)</span><input type="url" name="linkUrl" pattern="https://.*" placeholder="https://" /></label>
          <div className="small muted" style={{ marginTop: 6 }}>Poll choices, for the Poll post type. Two to six.</div>
          <div className="grid g3">{[1, 2, 3, 4, 5, 6].map(i => <input key={i} name="pollOptions" maxLength={120} aria-label={`Poll choice ${i}`} placeholder={`Choice ${i}`} />)}</div>
          <label className="fld"><span>Publish at, Central time (for Schedule)</span><input type="datetime-local" name="scheduledAt" /></label>
        </details>
        <div style={{ marginTop: 10, display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <span className="btns"><button className="btn btn-line" name="action" value="draft">Save as draft</button><button className="btn btn-line" name="action" value="schedule">Schedule</button><button className="btn btn-gold" name="action" value="publish">Post</button></span></div>
      </form>
      <div className="small" style={{ marginTop: 10 }}><Link href="/portal/feed/manage" data-testid="my-posts-link">My posts</Link>: drafts, scheduled posts, edits and removals.</div>
      <div className="chips" style={{ margin: '14px 0' }}>
        {filters.map(([k, l]) => <Link key={k} className="chip" aria-current={filter === k && !category ? 'true' : undefined} href={`/portal/feed?filter=${k}`}>{l}</Link>)}
      </div>
      {filter === 'questions' ? <div className="row" data-testid="question-filters" style={{ margin: '0 0 14px' }}><div className="chips">
        {([['all', 'All questions'], ['waiting', 'Waiting for an answer'], ['answered', 'Answered']] as const).map(([k, l]) =>
          <Link key={k} className="chip" data-qfilter={k} aria-current={answered === k ? 'true' : undefined} href={`/portal/feed?filter=questions${k === 'all' ? '' : `&answered=${k}`}`}>{l}{feed.ok && feed.data.questionCounts ? ` (${feed.data.questionCounts[k]})` : ''}</Link>)}</div>
        <Link className="btn btn-gold" href="/portal/feed?filter=questions&ask=1#composer">Ask a question</Link></div> : null}
      {categories.length ? <div className="chips" style={{ margin: '0 0 14px' }}>
        {categories.map(c => <Link key={c.key} className="chip" aria-current={category === c.key ? 'true' : undefined} href={`/portal/feed?category=${c.key}`}>{c.name}</Link>)}
      </div> : null}
      {feed.ok && feed.data.pinned?.length ? <div data-testid="pinned-posts">{feed.data.pinned.map(card)}</div> : null}
      {!feed.ok ? <ApiNotice error={feed} /> : feed.data.posts.length ? feed.data.posts.map(card) : <Empty title="No posts yet">Be the first member to share an update.</Empty>}
      <PostImpressions />
    </>
  );
}
