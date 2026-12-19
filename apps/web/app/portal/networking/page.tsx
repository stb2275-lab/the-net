import Link from 'next/link';
import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title, MembersLine } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Tabs, Tag, human } from '@/components/portal/Kit';

// RR-151 (C21-0127, C21-0128): networking dashboard and this week's personalized networking recommendations.
type Pending = { id: string; status: string; createdAt: string; what: string; link: string };
type Overview = {
  introductions: { waitingOnYou: Pending[]; waitingOnOthers: Pending[] };
  relationships: { businessId: string; name: string; slug: string; lastContact: string | null; introductions: number; meetings: number; referralsSent: number; referralsReceived: number; rooms: number }[];
  referrals: { sentOpen: number; sentWon: number; sentTotal: number; receivedOpen: number; receivedWon: number; receivedTotal: number };
  collaboration: { rooms: { id: string; name: string; kind: string; status: string; joinedAt: string; businesses: number; link: string }[]; meetingsHeld: { id: string; with: string; at: string | null }[] };
  note: string;
};
type Weekly = {
  weekStart: string; weekEnd: string;
  summary: { suggestions: number; introductionsToAnswer: number; referralFollowUps: number; events: number; reconnect: number };
  suggestions: { businessId: string; name: string; slug: string; city: string | null; industry: string | null; reasons: string[]; links: { view: string; introduction: string; referral: string } }[];
  introductionsToAnswer: Pending[];
  referralFollowUps: { id: string; number: string; prospect: string; stage: string; followUpDate: string | null; what: string; link: string }[];
  events: { id: string; title: string; startsAt: string; place: string | null; link: string }[];
  reconnect: { businessId: string; name: string; slug: string; lastContact: string; links: { view: string; meeting: string } }[];
  note: string;
};

const day = (iso: string | null) => (iso ? dateParts(iso).full : 'Not recorded');
const longDay = (d: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(d + 'T12:00:00Z'));

type Finder = {
  type: string; label: string; rule: string; missing: string | null; total?: number;
  types: { key: string; label: string; rule: string }[];
  matches: { businessId: string; name: string; slug: string; city: string | null; industry: string | null; reasons: string[]; links: { view: string; introduction: string; referral: string } }[];
};

export default async function Networking({ searchParams }: { searchParams: Promise<Awaited<SP> & { biz?: string; type?: string }> }) {
  const sp = await searchParams;
  const { me, biz: first } = await portalContext('/portal/networking');
  const biz = me.businesses.find(b => b.id === sp.biz) ?? first;
  if (!biz) return <><Title>Networking</Title><Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }}>Networking is between member businesses.</Empty></>;
  const tab = sp.tab === 'weekly' ? 'weekly' : sp.tab === 'find' ? 'find' : 'overview';
  return (
    <>
      <Title sub="Your introductions, relationships, referrals and collaboration in one place, and who to meet this week." steps={['Check This week for the members suggested for you.', 'Use Find business relationships to look for customers, suppliers, subcontractors and partners.', 'Ask for an introduction or send a message.', 'Your numbers update as you meet and refer.']}>Networking</Title>
      <MembersLine />
      <Tabs base={sp.biz ? `/portal/networking?biz=${sp.biz}` : '/portal/networking'} current={tab} tabs={[['overview', 'Networking dashboard'], ['weekly', 'This week'], ['find', 'Find business relationships']]} />
      {tab === 'overview' ? <Dashboard bizId={biz.id} /> : tab === 'weekly' ? <ThisWeek bizId={biz.id} /> : <FindRelationships bizId={biz.id} bizParam={sp.biz} type={sp.type} />}
    </>
  );
}

function PendingList({ rows, empty }: { rows: Pending[]; empty: string }) {
  if (!rows.length) return <p className="muted">{empty}</p>;
  return <div className="rows">{rows.map(r => <div key={r.id} className="row" data-testid="net-pending"><div><strong>{r.what}</strong><div className="small muted">Asked {day(r.createdAt)}</div></div><Link className="btn btn-quiet" href={r.link}>Open</Link></div>)}</div>;
}

async function Dashboard({ bizId }: { bizId: string }) {
  const r = await api<Overview>(`/v1/networking/overview?businessId=${bizId}`);
  if (!r.ok) return <ApiNotice error={r} />;
  const d = r.data; const f = d.referrals;
  return (
    <div data-testid="net-dashboard">
      <div className="grid g2">
        <div className="panel"><h2>Waiting on you</h2><PendingList rows={d.introductions.waitingOnYou} empty="No introduction is waiting on you." /></div>
        <div className="panel"><h2>Waiting on others</h2><PendingList rows={d.introductions.waitingOnOthers} empty="You have no introduction request waiting." /></div>
      </div>
      <div className="panel" style={{ marginTop: 20 }} data-testid="net-referrals">
        <h2>Referrals</h2>
        <div className="grid g3">
          <div><div className="eyebrow">Given</div><p><strong data-fig="sentTotal">{f.sentTotal}</strong> in all, <span data-fig="sentOpen">{f.sentOpen}</span> open, <span data-fig="sentWon">{f.sentWon}</span> won</p></div>
          <div><div className="eyebrow">Received</div><p><strong data-fig="receivedTotal">{f.receivedTotal}</strong> in all, <span data-fig="receivedOpen">{f.receivedOpen}</span> open, <span data-fig="receivedWon">{f.receivedWon}</span> won</p></div>
          <div className="btns"><Link className="btn btn-quiet" href="/portal/referrals">Open referrals</Link></div>
        </div>
      </div>
      <div className="panel" style={{ marginTop: 20 }}>
        <h2>Active relationships</h2>
        {d.relationships.length ? <div className="rows">{d.relationships.map(x => (
          <div key={x.businessId} className="row" data-testid="net-relationship">
            <div><strong>{x.name}</strong><div className="small muted">Last contact {day(x.lastContact)}</div>
              <div className="tags">{x.introductions > 0 && <Tag>Introduced</Tag>}{x.meetings > 0 && <Tag>{x.meetings === 1 ? '1 one-to-one' : `${x.meetings} one-to-ones`}</Tag>}
                {x.referralsSent > 0 && <Tag>{`${x.referralsSent} referral${x.referralsSent === 1 ? '' : 's'} given`}</Tag>}{x.referralsReceived > 0 && <Tag gold>{`${x.referralsReceived} referral${x.referralsReceived === 1 ? '' : 's'} received`}</Tag>}
                {x.rooms > 0 && <Tag>{x.rooms === 1 ? 'Same collaboration room' : `${x.rooms} collaboration rooms`}</Tag>}</div></div>
            <Link className="btn btn-quiet" href={`/m/${x.slug}`}>View</Link>
          </div>))}</div> : <p className="muted">Relationships appear here after an accepted introduction, a one-to-one, a referral or a shared collaboration room.</p>}
      </div>
      <div className="grid g2" style={{ marginTop: 20 }}>
        <div className="panel" data-testid="net-rooms"><h2>Collaboration rooms</h2>
          {d.collaboration.rooms.length ? <div className="rows">{d.collaboration.rooms.map(x => <div key={x.id} className="row"><div><strong>{x.name}</strong><div className="small muted">{human(x.status)} · joined {day(x.joinedAt)} · {x.businesses} businesses</div></div><Link className="btn btn-quiet" href={x.link}>Open</Link></div>)}</div>
            : <p className="muted">Your business is not in a collaboration room yet.</p>}</div>
        <div className="panel"><h2>One-to-ones held</h2>
          {d.collaboration.meetingsHeld.length ? <div className="rows">{d.collaboration.meetingsHeld.map(x => <div key={x.id} className="row"><div><strong>{x.with}</strong><div className="small muted">{day(x.at)}</div></div></div>)}</div>
            : <p className="muted">No one-to-one marked as held yet.</p>}</div>
      </div>
      <p className="small muted" style={{ marginTop: 12 }}>{d.note}</p>
    </div>
  );
}

async function ThisWeek({ bizId }: { bizId: string }) {
  const r = await api<Weekly>(`/v1/networking/weekly?businessId=${bizId}`);
  if (!r.ok) return <ApiNotice error={r} />;
  const w = r.data;
  return (
    <div data-testid="net-weekly">
      <p className="lede" data-testid="net-week">Week of {longDay(w.weekStart)} to {longDay(w.weekEnd)}</p>
      <div className="panel" data-testid="net-suggestions"><h2>Businesses to meet</h2>
        {w.suggestions.length ? <div className="grid g3">{w.suggestions.map(s => (
          <div key={s.businessId} className="panel match" data-testid="net-suggestion"><h3>{s.name}</h3><p className="small muted">{[s.industry, s.city].filter(Boolean).join(' · ')}</p>
            <ul className="small">{s.reasons.map(x => <li key={x}>{x}</li>)}</ul>
            <div className="btns"><Link className="btn btn-gold" href={s.links.introduction}>Ask for an introduction</Link><Link className="btn btn-quiet" href={s.links.view}>View</Link></div></div>))}</div>
          : <p className="muted">No new business fits this week. Suggestions come from member businesses in your industry or city, or ones that offer or look for what you do.</p>}
      </div>
      <div className="panel" style={{ marginTop: 20 }}><h2>Introductions to answer</h2><PendingList rows={w.introductionsToAnswer} empty="No introduction is waiting on you." /></div>
      <div className="panel" style={{ marginTop: 20 }} data-testid="net-followups"><h2>Referral follow-ups</h2>
        {w.referralFollowUps.length ? <div className="rows">{w.referralFollowUps.map(x => <div key={x.id} className="row" data-testid="net-followup"><div><strong>{x.what}</strong><div className="small muted">{x.number} · {x.prospect} · {human(x.stage)}{x.followUpDate ? ` · follow up by ${longDay(x.followUpDate)}` : ''}</div></div><Link className="btn btn-quiet" href={x.link}>Open</Link></div>)}</div>
          : <p className="muted">No referral needs a follow-up this week.</p>}
      </div>
      <div className="grid g2" style={{ marginTop: 20 }}>
        <div className="panel" data-testid="net-events"><h2>Events in the next 7 days</h2>
          {w.events.length ? <div className="rows">{w.events.map(e => <div key={e.id} className="row"><div><strong>{e.title}</strong><div className="small muted">{dateParts(e.startsAt).full}{e.place ? ` · ${e.place}` : ''}</div></div><Link className="btn btn-quiet" href={e.link}>Register</Link></div>)}</div>
            : <p className="muted">No event you have not registered for in the next 7 days.</p>}</div>
        <div className="panel" data-testid="net-reconnect"><h2>Pick back up</h2>
          {w.reconnect.length ? <div className="rows">{w.reconnect.map(x => <div key={x.businessId} className="row"><div><strong>{x.name}</strong><div className="small muted">Last contact {day(x.lastContact)}</div></div><Link className="btn btn-quiet" href={x.links.meeting}>Ask for a one-to-one</Link></div>)}</div>
            : <p className="muted">No relationship has gone quiet for more than 60 days.</p>}</div>
      </div>
      <p className="small muted" style={{ marginTop: 12 }}>{w.note}</p>
    </div>
  );
}

async function FindRelationships({ bizId, bizParam, type }: { bizId: string; bizParam?: string; type?: string }) {
  const kinds = ['customers', 'suppliers', 'subcontracting', 'joint_marketing', 'professional_services', 'purchasing'];
  const k = kinds.includes(type ?? '') ? type! : 'customers';
  const r = await api<Finder>(`/v1/networking/relationships?businessId=${bizId}&type=${k}`);
  if (!r.ok) return <ApiNotice error={r} />;
  const f = r.data;
  const href = (key: string) => `/portal/networking?${bizParam ? `biz=${bizParam}&` : ''}tab=find&type=${key}`;
  return (
    <div data-testid="net-find">
      <p className="lede">Pick the kind of business relationship you want. Each list follows one plain rule and only uses what member businesses wrote on their own profiles and listings.</p>
      <div className="tags" data-testid="rel-kinds">{f.types.map(x => x.key === f.type
        ? <span key={x.key} className="tag gold" data-testid={`rel-kind-${x.key}`} aria-current="true">{x.label}</span>
        : <Link key={x.key} className="tag" href={href(x.key)} data-testid={`rel-kind-${x.key}`}>{x.label}</Link>)}</div>
      <div className="panel" style={{ marginTop: 16 }} data-testid="rel-results">
        <h2>{f.label}</h2>
        <p className="small muted" data-testid="rel-rule">{f.rule}</p>
        {f.missing ? <p data-testid="rel-missing">{f.missing} <Link href="/portal/profile">Open My Profile</Link></p>
          : f.matches.length ? <>
            <p className="small muted" data-testid="rel-count">{f.total === 1 ? '1 business fits.' : `${f.total} businesses fit.`}{(f.total ?? 0) > f.matches.length ? ` Showing the best ${f.matches.length}.` : ''}</p>
            <div className="grid g3">{f.matches.map(m => (
              <div key={m.businessId} className="panel match" data-testid="rel-match"><h3>{m.name}</h3><p className="small muted">{[m.industry, m.city].filter(Boolean).join(' · ')}</p>
                <ul className="small">{m.reasons.map(x => <li key={x}>{x}</li>)}</ul>
                <div className="btns"><Link className="btn btn-gold" href={m.links.introduction}>Ask for an introduction</Link><Link className="btn btn-quiet" href={m.links.view}>View</Link></div></div>))}</div></>
          : <p className="muted" data-testid="rel-none">No member business fits this yet. Businesses you already work with are left out, and the list grows as members fill in their profiles.</p>}
      </div>
    </div>
  );
}
