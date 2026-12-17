import Link from 'next/link';
import { api } from '@/lib/api';
import { portalContext } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Flash, Tag, human } from '@/components/portal/Kit';

const STATUSES: [string, string][] = [['all', 'All'], ['published', 'Published'], ['draft', 'Drafts'], ['scheduled', 'Scheduled'], ['removed', 'Removed']];
/** A saved time as a Central date-time-local value, so the schedule field opens on the post's own time. */
function centralLocal(iso: string) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(iso));
  const g = (t: string) => p.find(x => x.type === t)?.value ?? '';
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}`;
}

export default async function MyPosts({ searchParams }: { searchParams: Promise<{ status?: string; edit?: string; err?: string; ok?: string }> }) {
  await portalContext('/portal/feed/manage');
  const sp = await searchParams;
  const status = STATUSES.some(([k]) => k === sp.status) ? sp.status! : 'all';
  const back = `/portal/feed/manage?status=${status}`;
  const r = await api<{ posts: any[] }>(`/v1/social/posts/mine?status=${status}&limit=50`);
  return (
    <>
      <Title sub="Every post you wrote, by status. Edit the text or who sees it, publish a draft, or remove a post. Photos and mentions stay as they are when you edit.">My posts</Title>
      <Flash sp={sp} />
      <div className="btns" style={{ marginBottom: 10 }}><Link className="btn btn-line" href="/portal/feed">Back to the feed</Link></div>
      <nav className="chips" aria-label="Post status" style={{ margin: '0 0 14px' }}>
        {STATUSES.map(([k, l]) => <Link key={k} className="chip" aria-current={status === k ? 'true' : undefined} href={`/portal/feed/manage?status=${k}`}>{l}</Link>)}
      </nav>
      {!r.ok ? <ApiNotice error={r} /> : r.data.posts.length ? <div data-testid="my-posts">{r.data.posts.map(p => {
        const when = p.status === 'scheduled' && p.scheduledAt ? `Scheduled for ${dateParts(p.scheduledAt).long}` : p.publishedAt ? dateParts(p.publishedAt).long : 'Not published';
        const editing = sp.edit === p.id && p.canEdit;
        return (
          <article key={p.id} className="panel" data-testid="my-post" data-status={p.status}>
            <div className="small muted"><Tag gold={p.status === 'published'}>{human(p.status)}</Tag> {p.visibility === 'public' ? 'Everyone' : 'Members'} · {when}{p.editedAt ? ' · Edited' : ''}{p.category ? <> · {p.category.name}</> : null}</div>
            {p.status === 'removed' && p.removedReason ? <div className="small" style={{ marginTop: 6 }}>{p.removedReason.startsWith('Held for review') ? 'Waiting for a moderator to review words in this post.' : `Removed: ${p.removedReason}`}</div> : null}
            {editing ? (
              <Act path={`/v1/social/posts/${p.id}`} method="PUT" back={back}>
                <label className="fld"><span>Post</span><textarea name="body" rows={4} maxLength={3000} required defaultValue={p.body} /></label>
                <label className="fld"><span>Who sees it</span><select name="visibility" defaultValue={p.visibility}><option value="members">Members</option><option value="public">Everyone</option></select></label>
                {p.status === 'scheduled' ? <label className="fld"><span>Scheduled time, Central</span><input type="datetime-local" name="scheduledAt:dt" required defaultValue={p.scheduledAt ? centralLocal(p.scheduledAt) : ''} /></label> : null}
                <input type="hidden" name="action" value={p.status === 'scheduled' ? 'schedule' : p.status === 'draft' ? 'draft' : 'publish'} />
                <div className="btns"><Btn>Save changes</Btn><Link className="btn btn-quiet" href={back}>Cancel</Link></div>
              </Act>
            ) : <p style={{ whiteSpace: 'pre-wrap', margin: '8px 0' }}>{p.body}</p>}
            {p.mediaAssetIds.length ? <div className="small muted">{p.mediaAssetIds.length === 1 ? '1 photo' : `${p.mediaAssetIds.length} photos`}</div> : null}
            {p.status === 'published' ? <div className="small muted">{p.counts.reactions} likes · {p.counts.comments} comments · {p.counts.reposts} reposts</div> : null}
            {!editing ? <div className="btns small" style={{ marginTop: 8 }}>
              {p.status === 'published' ? <Link className="btn btn-line" href={p.permalink}>View post</Link> : null}
              {p.canEdit ? <Link className="btn btn-line" href={`${back}&edit=${p.id}`}>Edit</Link> : null}
              {p.status === 'draft' || p.status === 'scheduled' ? <Act path={`/v1/social/posts/${p.id}`} method="PUT" back={back} inline>
                <input type="hidden" name="body" value={p.body} /><input type="hidden" name="visibility" value={p.visibility} /><input type="hidden" name="action" value="publish" /><Btn>Publish now</Btn></Act> : null}
            </div> : null}
            {!editing ? <Act path={`/v1/social/posts/${p.id}`} method="DELETE" back={back} className="small">
              <details><summary>Remove this post</summary>
                <label className="small chk"><input type="checkbox" name="_confirm" required /> Yes, remove it. It leaves the feed and cannot be brought back.</label>
                <div className="btns"><Btn kind="dark">Remove post</Btn></div></details>
            </Act> : null}
          </article>
        );
      })}</div> : <Empty title={status === 'all' ? 'No posts yet' : `No ${STATUSES.find(([k]) => k === status)![1].toLowerCase()}`} action={{ href: '/portal/feed', label: 'Go to the feed' }}>Posts you write on the feed show here.</Empty>}
    </>
  );
}
