import Link from 'next/link';
import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Flash, Tag, human } from '@/components/portal/Kit';

type Saved = { items: { kind: string; refId: string; title: string; href: string; note: string | null; savedAt: string; startsAt: string | null }[];
  listings: { id: string; name: string; kind: string; business: string; slug: string; savedAt: string }[]; posts: { id: string; body: string; kind: string; by: string; savedAt: string }[] };

export default async function SavedPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  await portalContext('/portal/saved');
  const r = await api<Saved>('/v1/ecosystem/saved');
  const back = '/portal/saved';
  if (!r.ok) return <><Title>Saved</Title><ApiNotice error={r} /></>;
  const { items, listings, posts } = r.data;
  const total = items.length + listings.length + posts.length;
  return (
    <>
      <Title sub="Businesses, events, offers and posts you set aside. Only you can see this list.">Saved</Title>
      <Flash sp={sp} />
      {!total ? <Empty title="Nothing saved yet" action={{ href: '/portal/members', label: 'Browse members' }}>Use Save on a member, an event, a storefront item or a post to keep it here.</Empty> : null}
      {items.length ? <div className="panel"><h2>Members, events and opportunities</h2>{items.map(i => (
        <div key={i.kind + i.refId} className="row"><div><Tag>{human(i.kind)}</Tag> <Link href={i.href}><b>{i.title}</b></Link>
          <div className="small muted">{i.startsAt ? `${dateParts(i.startsAt).long} · ` : ''}Saved {dateParts(i.savedAt).long}{i.note ? ` · ${i.note}` : ''}</div></div>
          <Act path="/v1/ecosystem/saved" back={back}><input type="hidden" name="kind" value={i.kind} /><input type="hidden" name="refId" value={i.refId} /><input type="hidden" name="saved:b" value="false" /><Btn kind="quiet">Remove</Btn></Act></div>
      ))}</div> : null}
      {listings.length ? <div className="panel"><h2>Storefront items</h2>{listings.map(l => (
        <div key={l.id} className="row"><div><b>{l.name}</b> <Tag>{human(l.kind)}</Tag><div className="small muted">{l.business} · saved {dateParts(l.savedAt).long}</div></div>
          <div className="btns"><Link className="btn btn-line" href={`/portal/inquiries?listing=${l.id}`}>Ask or book</Link><Link className="btn btn-quiet" href={`/m/${l.slug}`}>View business</Link></div></div>
      ))}</div> : null}
      {posts.length ? <div className="panel"><h2>Posts</h2>{posts.map(p => (
        <div key={p.id} className="row"><div><b>{p.by}</b> <Tag>{human(p.kind)}</Tag><p className="small" style={{ margin: '4px 0 0' }}>{p.body.slice(0, 220)}</p></div><Link className="small" href="/portal/feed">Open feed</Link></div>
      ))}</div> : null}
    </>
  );
}
