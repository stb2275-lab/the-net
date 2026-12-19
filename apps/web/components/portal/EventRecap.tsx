// RR-210 (V30 0058 port): photos and videos from the host business media library shown after an event ends. No outside video links
// (Steven, 19 December 2026 02:40 UTC: on-site uploads only).
import Link from 'next/link';
import { api } from '@/lib/api';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick, Tag } from './Kit';

type Asset = { id: string; kind: string; caption: string; name: string | null; state: string; confirmed: boolean; eligible: boolean; reason: string | null };
type Recap = { canManage: boolean; canModerate: boolean; discussionPostId: string | null; visibility: string; assets: Asset[]; hasMore: boolean };
const STATE: Record<string, string> = { visible: 'Showing', withdrawn: 'Withdrawn by the host', removed: 'Removed by THE NET' };

async function Media({ id, kind, caption, authenticated }: { id: string; kind: string; caption: string; authenticated: boolean }) {
  const m = await api<{ url?: string; thumbnailUrl?: string | null; altText?: string | null; kind: string }>(`/v1/media/${id}`, { auth: authenticated });
  if (!m.ok || !m.data.url) return <p className="small muted">This file is not available right now.</p>;
  return m.data.kind === 'video' || kind !== 'photo'
    ? <video controls preload="metadata" src={m.data.url} poster={m.data.thumbnailUrl ?? undefined} style={{ width: '100%' }} />
    : <img src={m.data.url} alt={m.data.altText || caption || 'Event photo'} style={{ width: '100%', height: 'auto' }} />;
}

export async function EventRecap({ id, back, authenticated, offset = 0, editor = false }: { id: string; back: string; authenticated: boolean; offset?: number; editor?: boolean }) {
  const base = `/v1/events/${id}`;
  const r = await api<Recap>(`${base}/recap?offset=${offset}`, { auth: authenticated });
  if (!r.ok) return editor ? <ApiNotice error={r} /> : null;
  const d = r.data, edit = editor && d.canManage, mod = editor && d.canModerate;
  const options = edit ? await api<{ assets: { id: string; kind: string; name: string | null }[]; hasMore: boolean }>(`${base}/recap/options?offset=${offset}`) : null;
  const page = (n: number) => back + (back.includes('?') ? '&' : '?') + 'recapOffset=' + n;
  const shown = d.assets.filter(x => editor || (x.state === 'visible' && x.confirmed && x.eligible));
  if (!editor && !shown.length) return null;
  const removal = (x: Asset) => (x.state === 'removed' || (!edit && !mod) || (edit && !mod && x.state !== 'visible')) ? null
    : <Act path={`${base}/recap/asset/${x.id}/remove`} back={page(offset)}><Field label="Reason" name="reason" required />{mod ? <input type="hidden" name="moderation:b" value="true" /> : null}<Btn kind="line">{mod ? 'Remove for good' : 'Withdraw'}</Btn></Act>;
  return (
    <section className="panel" style={{ marginTop: 20 }} data-testid="event-recap">
      <h2>Event recap</h2>
      {d.discussionPostId ? <p><Link className="btn btn-line" href={`/social/p/${d.discussionPostId}`}>Continue the event discussion</Link></p> : null}
      {!shown.length ? <p className="muted">No recap photos or videos yet.</p> : null}
      <div className="grid g2">{shown.map(x => (
        <div className="panel" key={x.id} data-testid="recap-item">
          {x.state === 'visible' && x.confirmed && x.eligible ? <Media id={x.id} kind={x.kind} caption={x.caption} authenticated={authenticated} /> : <Tag>{STATE[x.state] ?? x.state}</Tag>}
          <p>{x.caption || (editor ? x.name : '') || (x.kind === 'photo' ? 'Photo' : 'Video')}</p>
          {editor && x.reason ? <p className="small muted">Reason: {x.reason}</p> : null}
          {removal(x)}
        </div>))}</div>
      {edit ? <div className="panel" style={{ marginTop: 18 }} data-testid="recap-add">
        <h3>Add photos and videos</h3>
        <p className="small muted">Only files in your business media library that are ready and have the same audience as this event ({d.visibility === 'public' ? 'public' : 'members only'}) are listed.</p>
        {options && !options.ok ? <ApiNotice error={options} /> : options?.ok && options.data.assets.length ? (['photo', 'video'] as const).map(k => {
          const items = options.data.assets.filter(x => x.kind === (k === 'photo' ? 'image' : 'video'));
          return items.length ? <Act key={k} path={`${base}/media`} back={page(offset)}><input type="hidden" name="kind" value={k} />
            <Pick label={k === 'photo' ? 'Photo' : 'Video'} name="assetId" options={items.map(x => [x.id, x.name || 'Untitled file'] as [string, string])} required />
            <Field label="Caption" name="caption" />
            <label className="chk small"><input type="checkbox" name="rightsConfirmed:b" required /> I have the rights and the permission of the people shown to share this with the event audience.</label>
            <Btn>Add {k}</Btn></Act> : null;
        }) : <p className="small">No matching files in your media library yet.</p>}
      </div> : null}
      {(offset > 0 || d.hasMore || (options?.ok && options.data.hasMore)) ? <div className="btns">{offset > 0 ? <Link href={page(Math.max(0, offset - 50))}>Previous</Link> : null}{(d.hasMore || (options?.ok && options.data.hasMore)) ? <Link href={page(offset + 50)}>Next</Link> : null}</div> : null}
    </section>
  );
}
