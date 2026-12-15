import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Tag, Tabs } from '@/components/portal/Kit';

type Member = { userId: string; businessId: string; name: string; headline: string | null; business: string; slug: string; city: string | null; region: string | null; industry: string | null };

export default async function Members({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  await portalContext('/portal/members');
  const tab = sp.tab ?? 'members';
  const r = await api<{ members: Member[]; byCity: { place: string; count: number }[] }>(`/v1/classroom/members${sp.q ? `?q=${encodeURIComponent(sp.q)}` : ''}`);
  if (!r.ok) return (<><Title>Members</Title>{r.status === 403 ? <Empty title="Members only" action={{ href: '/join', label: 'Apply for membership' }}>The member list opens once your membership is active.</Empty> : <ApiNotice error={r} />}</>);
  const { members, byCity } = r.data;
  const max = Math.max(1, ...byCity.map(c => c.count));
  return (
    <>
      <Title sub="Every active member of THE NET, by business, industry and city.">Members and map</Title>
      <Tabs base="/portal/members" current={tab} tabs={[['members', 'Members'], ['map', 'Member map']]} />
      <form className="btns" action="/portal/members"><input type="hidden" name="tab" value={tab} /><label className="fld" style={{ flex: 1 }}><span>Search by name, business, industry or city</span><input name="q" defaultValue={sp.q ?? ''} /></label><button className="btn btn-line">Search</button></form>
      {tab === 'members' ? (members.length ? <div className="grid g3">{members.map(m => (
        <div key={m.userId + m.slug} className="card"><h3>{m.name}</h3><p className="small" style={{ margin: 0 }}><a href={`/members/${m.slug}`}>{m.business}</a></p>
          <div className="small muted">{[m.industry, [m.city, m.region].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</div>{m.headline ? <p className="small muted">{m.headline}</p> : null}
          <div className="btns"><a className="btn btn-quiet" href={`/portal/messages?biz=${m.businessId}`}>Message</a><a className="btn btn-quiet" href={`/portal/referrals?tab=new`}>Refer</a></div></div>))}</div>
        : <div className="panel"><p className="muted">No members match.</p></div>)
        : (<div className="panel"><h2>Where members are</h2><p className="small muted">Grouped by the city on each member business profile. Street addresses are never shown.</p>
          {byCity.length ? byCity.map(c => (
            <div key={c.place} className="row"><span style={{ minWidth: 220 }}>{c.place}</span><span style={{ flex: 1, margin: '0 14px', height: 10, borderRadius: 6, background: 'var(--ivory-200)' }}><span style={{ display: 'block', height: 10, borderRadius: 6, width: `${(c.count / max) * 100}%`, background: 'var(--gold-500)' }} /></span><Tag gold>{c.count}</Tag></div>))
            : <p className="muted">No members yet.</p>}</div>)}
    </>
  );
}
