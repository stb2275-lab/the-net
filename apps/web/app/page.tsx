import { SpotlightList } from '@/components/SpotlightList';
import Link from 'next/link';
import { api } from '@/lib/api';
import { Icon } from '@/components/Icon';
import { Empty, Feature } from '@/components/Bits';
import fs from 'node:fs';
import path from 'node:path';
import { EventRow } from '@/components/EventRow';
import { currentUser } from '@/lib/api';
import { HeroJoin } from './HeroJoin';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const [events, clipsR, members, inds, me, refs, hlR] = await Promise.all([
    api<{ events: any[] }>('/v1/events?limit=2', { auth: false }),
    api<{ clips: { id: string; title: string; url: string; caption: string | null; business: { name: string; slug: string } }[] }>('/v1/spotlight/clips?limit=3', { auth: false }),
    api<{ businesses: any[] }>('/v1/businesses?limit=3&verifiedOnly=true', { auth: false }),
    api<{ industries: { id: number; name: string; parentId: number | null }[] }>('/v1/industries', { auth: false }),
    currentUser(),
    api<{ referrers: { id: string; name: string; city: string | null }[] }>('/v1/referral-leaders/referrers', { auth: false }),
    api<{ events: Record<string, any> }>('/v1/referral-leaders/highlights/by-event', { auth: false }),
  ]);
  const hl = hlR.ok ? hlR.data.events : {};
  const industries = inds.ok ? inds.data.industries.filter(i => !i.parentId).map(i => ({ id: i.id, name: i.name })) : [];
  const next = events.ok ? events.data.events.slice(0, 2) : [];
  const featured = members.ok ? members.data.businesses : [];
  const clips = clipsR.ok ? clipsR.data.clips : [];
  const steps = stepCards();
  return (
    <>
      <section className="dark hero hero-event">
        <div className="wrap">
          <div className="hero-copy hero-copy-join">
            <div className="hj-head">
              <div className="eyebrow">Dallas–Fort Worth</div>
              <h1>Where Dallas–Fort Worth business is <em>seen, referred</em> and recorded.</h1>
            </div>
            {me ? (
              <aside className="hero-join" aria-labelledby="hero-join-title">
                <div className="eyebrow">Welcome back</div>
                <h2 id="hero-join-title">Your member portal</h2>
                <p className="small hero-join-note">Your referrals, messages, CRM and My Numbers are in the portal.</p>
                <Link className="btn btn-gold btn-block" href="/portal">Open the member portal <Icon name="arrow" size={16} /></Link>
              </aside>
            ) : <HeroJoin industries={industries} referrers={refs.ok ? refs.data.referrers : []} />}
            <div className="hj-lede">
              <p className="lede">THE NET is a business network ecosystem. Members place each other on their own platforms and put each other in front of their audiences, with story pages, shared features, referrals and events, and a record of the business it brings them.</p>
              <div className="actions">
                <Link className="btn btn-line" href="/members">Find a member</Link>
                {me ? null : <Link className="btn btn-line" href="/login">Member login</Link>}
              </div>
            </div>
          </div>
          <figure className="hero-photo">
            <img src="/img/the-net-networking-event.webp" srcSet="/img/the-net-networking-event-960.webp 960w, /img/the-net-networking-event.webp 1680w" sizes="(max-width: 900px) 100vw, 1200px"
              alt="Members shake hands at a THE NET business networking evening event overlooking the Dallas skyline at night" width={1680} height={944} fetchPriority="high" />
          </figure>
        </div>
      </section>
      <SpotlightList home />

      <section className="section">
        <div className="wrap">
          <div className="head"><div><div className="eyebrow">Latest member clips</div><h2>Heard from the members</h2></div><Link className="btn btn-line" href="/media">All media</Link></div>
          {clips.length ? (
            <div className="grid g3">
              {clips.map(c => (
                <article key={c.id} className="card">
                  <a className="frame" href={c.url} target="_blank" rel="noopener noreferrer" style={{ marginBottom: 16 }} aria-label={`Play ${c.title}`}><div className="play"><Icon name="play" size={22} /></div></a>
                  <h3>{c.business.name}</h3><p className="small muted" style={{ margin: 0 }}>{c.title}</p>
                </article>
              ))}
            </div>
          ) : <Empty title="Member clips appear here">When a member approves a clip and chooses to show it publicly, the newest three are shown here.</Empty>}
        </div>
      </section>

      <section className="section ivory">
        <div className="wrap">
          <div className="head"><div><div className="eyebrow">Directory</div><h2>Our members</h2></div><Link className="btn btn-line" href="/members">All members</Link></div>
          {featured.length ? (
            <div className="grid g3">
              {featured.map(b => (
                <Link key={b.id} className="card" href={`/m/${b.slug}`}>
                  <h3>{b.name}</h3><p className="small muted" style={{ margin: 0 }}>{[b.city, b.region].filter(Boolean).join(', ')}</p>
                </Link>
              ))}
            </div>
          ) : <Empty title="Member stories appear here">Each approved member records a 45-second story. The newest three are shown here as soon as they are published.</Empty>}
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <div className="head"><div><div className="eyebrow">Next up</div><h2>On the calendar</h2></div><Link className="btn btn-line" href="/events">All events</Link></div>
          {next.length ? <div className="grid g2">{next.map(e => <EventRow key={e.id} e={e} highlight={hl[e.id]} />)}</div>
            : <Empty title={events.ok ? 'No events are scheduled yet' : 'The calendar is not reachable right now'}>Member mixers, showcases, ribbon cuttings and workshops are listed here once they are published.</Empty>}
        </div>
      </section>

      <section className="section dark">
        <div className="wrap">
          <div className="eyebrow">How it works</div>
          <h2 style={{ marginBottom: 36 }}>Membership, by design</h2>
          {steps.length === 12 ? (
            <div className="grid g4 step-cards">
              {steps.map((src, i) => <Link key={src} href="/join" className="step-card"><img src={src} alt={`How it works, step ${i + 1} of 12`} width={640} height={400} loading="lazy" /></Link>)}
            </div>
          ) : <div className="grid g4 steps">
            {[
              ['Apply', 'Tell the membership office who you are and what your business does. Every application is reviewed by a person.'],
              ['Tell your story', 'Build a private story page and storefront, then record the 45-second story the network will share.'],
              ['Bring three, get three', 'Introduce three businesses you trust and receive introductions from members who need what you do.'],
              ['Measure what it brings', 'Referrals, deals and business generated are confirmed by both sides and shown in My Numbers.'],
            ].map(([t, d]) => <div key={t} className="card step"><div className="num" /><h3>{t}</h3><p className="muted" style={{ margin: 0, color: 'var(--ivory-200)' }}>{d}</p></div>)}
          </div>}
        </div>
      </section>

      <section className="section ivory">
        <div className="wrap">
          <div className="eyebrow">Inside the network</div>
          <h2 style={{ marginBottom: 32 }}>Everything a member uses, in one place</h2>
          <div className="grid g3">
            <Feature icon="members" title="Member directory" href="/members">Search by what you need, not by name. Every listing links to a story page.</Feature>
            <Feature icon="community" title="Community" href="/community">Discussions, a member calendar, a member map and levels earned through real activity.</Feature>
            <Feature icon="academy" title="Academy" href="/academy">Courses on funding, contracting, grants, sales and AI, taught by members and partners.</Feature>
            <Feature icon="exchange" title="Business Exchange" href="/exchange">Member storefronts, the Business Wanted board and bartering between members.</Feature>
            <Feature icon="crm" title="Private CRM">Contacts, pipelines, campaigns and automations that belong to your business alone.</Feature>
            <Feature icon="impact" title="Economic impact" href="/impact">Business generated inside the network, confirmed by both parties and never estimated.</Feature>
          </div>
        </div>
      </section>

      <section className="section dark" style={{ textAlign: 'center' }}>
        <div className="wrap narrow">
          <div className="eyebrow">Membership</div>
          <h2>Bring three. Share audiences. Get seen.</h2>
          <p className="lede" style={{ margin: '0 auto 28px' }}>Membership is by application. The membership office reviews every request.</p>
          <Link className="btn btn-gold" href="/join">Become a member</Link>
        </div>
      </section>
    </>
  );
}


// The twelve How it works step cards are pictures supplied by the association: public/img/steps/step-01 to step-12 (16 by 10, webp, png or jpg).
function stepCards() {
  const dir = path.join(process.cwd(), 'public', 'img', 'steps');
  const out: string[] = [];
  for (let n = 1; n <= 12; n++) {
    const base = `step-${String(n).padStart(2, '0')}`;
    const f = ['webp', 'png', 'jpg'].map(e => `${base}.${e}`).find(x => fs.existsSync(path.join(dir, x)));
    if (f) out.push(`/img/steps/${f}`);
  }
  return out;
}
