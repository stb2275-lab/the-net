import Link from 'next/link';
import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Flash, Tag } from '@/components/portal/Kit';

type Community = { id: string; slug: string; name: string; description: string | null; status: string; members: number; joined: boolean; industries: { id: number; name: string }[] };

// RR-97 (PROMPT 15): industry communities. Members join the ones that fit their business; administrators create them.
export default async function Communities({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  await portalContext('/portal/communities');
  const back = '/portal/communities';
  const [r, ind] = await Promise.all([api<{ canManage: boolean; communities: Community[] }>('/v1/communities'), api<{ industries: { id: number; name: string; parentId: number | null }[] }>('/v1/industries', { auth: false })]);
  return (<>
    <Title sub="Each industry community brings together the members, posts, events, opportunities and group messages of its industries. Join as many as fit your business.">Industry Communities</Title>
    <Flash sp={sp} />
    {!r.ok ? <ApiNotice error={r} /> : (<>
      {r.data.communities.length ? (
        <div className="grid g2" data-testid="communities">
          {r.data.communities.map(c => (
            <article key={c.id} className="panel" data-testid="community" data-slug={c.slug}>
              <h2 style={{ marginTop: 0 }}><Link href={`/portal/communities/${c.slug}`}>{c.name}</Link> {c.status === 'archived' ? <Tag>Archived</Tag> : null} {c.joined ? <Tag gold>Joined</Tag> : null}</h2>
              {c.description ? <p className="muted">{c.description}</p> : null}
              <p className="small">Industries: {c.industries.map(i => i.name).join(', ')} · {c.members} {c.members === 1 ? 'member' : 'members'}</p>
              {c.status === 'active' ? <Act path={`/v1/communities/${c.id}/join`} back={back}>{c.joined ? <input type="hidden" name="leave:b" value="true" /> : null}<Btn kind={c.joined ? 'quiet' : 'gold'}>{c.joined ? 'Leave' : 'Join'}</Btn></Act> : null}
            </article>))}
        </div>) : <div className="panel"><p className="muted">No industry communities have been created yet.</p></div>}
      {r.data.canManage ? (
        <Act path="/v1/communities" back={back} next="/portal/communities/{id}" className="panel"><h2 data-testid="community-create">Create an industry community</h2>
          <Field label="Name" name="name" required />
          <Field label="Description" name="description" type="textarea" rows={2} />
          <fieldset className="field"><legend>Industries it covers</legend>
            <div style={{ columns: 3, fontSize: 14 }}>{ind.ok ? ind.data.industries.map(i => (
              <label key={i.id} style={{ display: 'block' }}><input type="checkbox" name="industryIds:a" value={String(i.id)} /> {i.name}</label>)) : null}</div>
          </fieldset>
          <Btn>Create community</Btn></Act>) : null}
    </>)}
  </>);
}
