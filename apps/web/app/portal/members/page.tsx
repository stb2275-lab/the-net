import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { Title, MembersLine } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Tag, Tabs, Act, Btn, Flash } from '@/components/portal/Kit';

const TABS: [string, string][] = [['members', 'Members'], ['social', 'Social profiles'], ['map', 'Member map'], ['chapters', 'Chapters']];
type Member = { userId: string; businessId: string; name: string; headline: string | null; business: string; slug: string; city: string | null; region: string | null; industry: string | null };

export default async function Members({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/members');
  const tab = sp.tab ?? 'members';
  if (tab === 'chapters') return <Chapters bizId={biz?.id ?? null} sp={sp} />;
  if (tab === 'social') return <Social sp={sp as any} />;
  const r = await api<{ members: Member[]; byCity: { place: string; count: number }[] }>(`/v1/classroom/members${sp.q ? `?q=${encodeURIComponent(sp.q)}` : ''}`);
  if (!r.ok) return (<><Title>Members and Map</Title>{r.status === 403 ? <Empty title="Members only" action={{ href: '/join', label: 'Apply for membership' }}>The member list opens once your membership is active.</Empty> : <ApiNotice error={r} />}</>);
  const { members, byCity } = r.data;
  const max = Math.max(1, ...byCity.map(c => c.count));
  return (
    <>
      <Title sub="Every active member of THE NET, by business, industry and city.">Members and Map</Title>
      <MembersLine />
      <Tabs base="/portal/members" current={tab} tabs={TABS} />
      <form className="btns" action="/portal/members"><input type="hidden" name="tab" value={tab} /><label className="fld" style={{ flex: 1 }}><span>Search by name, business, industry or city</span><input name="q" defaultValue={sp.q ?? ''} /></label><button className="btn btn-line">Search</button></form>
      {tab === 'members' ? (members.length ? <div className="grid g3">{members.map(m => (
        <div key={m.userId + m.slug} className="card"><h3>{m.name}</h3><p className="small" style={{ margin: 0 }}><a href={`/m/${m.slug}`}>{m.business}</a></p>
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

async function Chapters({ bizId, sp }: { bizId: string | null; sp: { err?: string; ok?: string } }) {
  const r = await api<{ chapters: { id: string; name: string; city: string | null; region: string | null; meets: string | null; status: string; lead: string | null; members: number; joined: boolean }[] }>(`/v1/ecosystem/chapters${bizId ? `?businessId=${bizId}` : ''}`);
  const back = '/portal/members?tab=chapters';
  return (
    <>
      <Title sub="Local chapters meet in their own part of Dallas Fort Worth and share one membership, one directory and one referral network.">Members and Map</Title>
      <Flash sp={sp} />
      <Tabs base="/portal/members" current="chapters" tabs={[['members', 'Members'], ['map', 'Member map'], ['chapters', 'Chapters']]} />
      {!r.ok ? <ApiNotice error={r} /> : !r.data.chapters.length ? <Empty title="No chapters yet">The membership office opens chapters as the network grows.</Empty> : (
        <div className="grid g3">{r.data.chapters.map(c => (
          <div key={c.id} className="card"><h3>{c.name} <Tag gold={c.status === 'active'}>{c.status === 'forming' ? 'Forming' : c.status === 'active' ? 'Active' : c.status === 'paused' ? 'Paused' : 'Closed'}</Tag></h3>
            <div className="small muted">{[c.city, c.region].filter(Boolean).join(', ')}{c.meets ? ` · ${c.meets}` : ''}</div>
            <div className="small">{c.members} member {c.members === 1 ? 'business' : 'businesses'}{c.lead ? ` · led by ${c.lead}` : ''}</div>
            {bizId && ['forming', 'active'].includes(c.status) ? <Act path={`/v1/ecosystem/chapters/${c.id}/membership`} back={back}><input type="hidden" name="businessId" value={bizId} /><input type="hidden" name="join:b" value={c.joined ? 'false' : 'true'} /><Btn kind={c.joined ? 'quiet' : 'gold'}>{c.joined ? 'Leave chapter' : 'Join chapter'}</Btn></Act> : null}
          </div>))}</div>)}
    </>
  );
}

// RR-136 (C21-0157): Social profiles view. Member businesses in good standing that chose to list social accounts; links open in a new tab.
type Profile = { businessId: string; business: string; slug: string; person: string | null; city: string | null; region: string | null; industry: string | null; links: { platform: string; label: string; url: string }[] };
async function Social({ sp }: { sp: { q?: string; industry?: string; platform?: string } }) {
  const qs = new URLSearchParams(); if (sp.q) qs.set('q', sp.q); if (sp.industry) qs.set('industry', sp.industry);
  const href = (platform?: string) => { const x = new URLSearchParams(qs); x.set('tab', 'social'); if (platform) x.set('platform', platform); return `/portal/members?${x}`; };
  const r = await api<{ profiles: Profile[]; platforms: { key: string; label: string; count: number }[]; industries: string[]; total: number }>(`/v1/classroom/members/social?${qs}${sp.platform ? `&platform=${encodeURIComponent(sp.platform)}` : ''}`);
  if (!r.ok) return (<><Title>Members and Map</Title>{r.status === 403 ? <Empty title="Members only" action={{ href: '/join', label: 'Apply for membership' }}>The member list opens once your membership is active.</Empty> : <ApiNotice error={r} />}</>);
  const { profiles, platforms, industries, total } = r.data;
  return (
    <>
      <Title sub="Social accounts that member businesses chose to list in Social connections.">Members and Map</Title>
      <Tabs base="/portal/members" current="social" tabs={TABS} />
      <form className="btns" action="/portal/members"><input type="hidden" name="tab" value="social" />
        <label className="fld" style={{ flex: 1 }}><span>Search by business, person, industry or city</span><input name="q" defaultValue={sp.q ?? ''} /></label>
        <label className="fld"><span>Industry</span><select name="industry" defaultValue={sp.industry ?? ''}><option value="">All industries</option>{industries.map(i => <option key={i} value={i}>{i}</option>)}</select></label>
        <button className="btn btn-line">Search</button></form>
      <nav className="chips" aria-label="Platforms" data-testid="social-platforms">
        <a className="chip" aria-current={!sp.platform ? 'true' : undefined} href={href()}>All platforms ({total})</a>
        {platforms.map(p => <a key={p.key} className="chip" aria-current={sp.platform === p.key ? 'true' : undefined} href={href(p.key)}>{p.label} ({p.count})</a>)}</nav>
      {profiles.length ? <div className="grid g3">{profiles.map(p => (
        <div key={p.businessId} className="card" data-testid="social-row"><h3><a href={`/m/${p.slug}`}>{p.business}</a></h3>
          {p.person ? <p className="small" style={{ margin: 0 }}>{p.person}</p> : null}
          <div className="small muted">{[p.industry, [p.city, p.region].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</div>
          <p className="small">{p.links.map((l, i) => <span key={l.url}>{i ? ' · ' : ''}<a href={l.url} target="_blank" rel="noopener noreferrer nofollow" data-platform={l.platform}>{l.label}</a></span>)}</p></div>))}</div>
        : <div className="panel"><p className="muted">No member businesses match.</p></div>}
    </>
  );
}
