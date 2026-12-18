import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick, Flash, Tag, human } from '@/components/portal/Kit';

export default async function Library({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/library');
  const r = await api<{ items: any[] }>(`/v1/spotlight/library${biz ? `?businessId=${biz.id}` : ''}`);
  return (
    <>
      <Title sub="Photos, clips and stories about your business. Approve anything the network team adds before it is used.">Content Library</Title>
      <details className="small" data-testid="library-more" style={{ marginBottom: 12 }}><summary>More detail</summary><p className="muted">Clips go into the Event Gallery as soon as they are posted. Administrators can take a clip down or stop a business from posting clips, and the reason is shown here.</p></details>
      <Flash sp={sp} />
      <div className="grid g2">
        <div className="panel"><h2>Library</h2>{!r.ok ? <ApiNotice error={r} /> : (r.data.items ?? []).length ? r.data.items.map(i => (
          <div key={i.id} className="row"><div><a href={i.url} target="_blank" rel="noopener noreferrer"><b>{i.title}</b></a> <Tag>{human(i.kind)}</Tag> {i.withdrawn ? <Tag gold>Withdrawn</Tag> : null} {i.kind === 'clip' ? (i.takenDown ? <Tag gold>Taken down</Tag> : i.public ? <Tag>In the Event Gallery</Tag> : null) : !i.approved ? <Tag gold>Waiting for approval</Tag> : null}
            <div className="small muted">{i.business.name}{i.caption ? ` · ${i.caption}` : ''}</div>{i.takenDown ? <div className="small">Taken down by an administrator: {i.takenDown.reason}</div> : null}</div>
            {!i.approved && i.kind !== 'clip' && biz && i.business.id === biz.id ? <Act path={`/v1/spotlight/library/${i.id}/approve`} back="/portal/library"><input type="hidden" name="approve:b" value="true" /><Btn kind="line">Approve</Btn></Act> : null}
            {i.kind === 'clip' && !i.takenDown && biz && i.business.id === biz.id ? <Act path={`/v1/spotlight/library/${i.id}/public`} back="/portal/library"><input type="hidden" name="show:b" value={i.public ? 'false' : 'true'} /><Btn kind="quiet">{i.public ? 'Remove from the Event Gallery' : 'Show in the Event Gallery'}</Btn></Act> : null}</div>
        )) : <p className="muted">Nothing in the library yet.</p>}</div>
        {biz ? <Act path="/v1/spotlight/library" back="/portal/library" className="panel"><h2>Add to your library</h2><input type="hidden" name="businessId" value={biz.id} />
          <Field label="Title" name="title" required /><Pick label="Type" name="kind" options={['clip', 'photo', 'story', 'quote', 'graphic'].map(k => [k, human(k)] as [string, string])} required />
          <Field label="Link (YouTube, Vimeo, Facebook, Instagram, TikTok and Loom play in the Event Gallery)" name="url" type="url" required placeholder="https://www.youtube.com/watch?v=" /><Field label="Caption" name="caption" /><Btn>Add</Btn></Act> : null}
      </div>
    </>
  );
}
