import Link from 'next/link';
import { api } from '@/lib/api';
import { Icon } from '@/components/Icon';
import { Empty, Feature, SponsorStrip } from '@/components/Bits';
import { EventRow } from '@/components/EventRow';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const [events, members] = await Promise.all([
    api<{ events: any[] }>('/v1/events?limit=2', { auth: false }),
    api<{ businesses: any[] }>('/v1/businesses?limit=3&verifiedOnly=true', { auth: false }),
  ]);
  const next = events.ok ? events.data.events.slice(0, 2) : [];
  const featured = members.ok ? members.data.businesses : [];
  return (
    <>
      <section className="dark hero hero-event">
        <div className="wrap">
          <div className="hero-copy">
            <div>
              <div className="eyebrow">This week on the Spotlight</div>
              <h1>Where Dallas–Fort Worth business is <em>seen, referred</em> and recorded.</h1>
            </div>
            <div>
              <p className="lede">THE NET is a private club for owners who would rather be introduced than advertised. Every member gets a story page, a seat in the referral network and a record of the business it brings them.</p>
              <div className="actions">
                <Link className="btn btn-gold" href="/join">Apply for membership <Icon name="arrow" size={16} /></Link>
                <Link className="btn btn-line" href="/members">Find a member</Link>
              </div>
            </div>
          </div>
          <figure className="hero-photo">
            <img src="/img/the-net-networking-event.webp" srcSet="/img/the-net-networking-event-960.webp 960w, /img/the-net-networking-event.webp 1680w" sizes="(max-width: 900px) 100vw, 1200px"
              alt="Members shake hands at a THE NET business networking event in a lounge overlooking the Dallas skyline at night" width={1680} height={944} fetchPriority="high" />
            <figcaption className="ai-label">AI-generated image</figcaption>
          </figure>
        </div>
      </section>

      <section className="section ivory">
        <div className="wrap">
          <div className="head"><div><div className="eyebrow">The Spotlight</div><h2>Latest member stories</h2></div><Link className="btn btn-line" href="/members">All members</Link></div>
          {featured.length ? (
            <div className="grid g3">
              {featured.map(b => (
                <Link key={b.id} className="card" href={`/m/${b.slug}`}>
                  <div className="frame" style={{ marginBottom: 16 }}><div className="play"><Icon name="play" size={22} /></div></div>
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
          {next.length ? <div className="grid g2">{next.map(e => <EventRow key={e.id} e={e} />)}</div>
            : <Empty title={events.ok ? 'No events are scheduled yet' : 'The calendar is not reachable right now'}>Member mixers, showcases, ribbon cuttings and workshops are listed here once they are published.</Empty>}
        </div>
      </section>

      <SponsorStrip sponsors={[]} />

      <section className="section dark">
        <div className="wrap">
          <div className="eyebrow">How it works</div>
          <h2 style={{ marginBottom: 36 }}>Membership, by design</h2>
          <div className="grid g4 steps">
            {[
              ['Apply', 'Tell the membership office who you are and what your business does. Every application is reviewed by a person.'],
              ['Tell your story', 'Build a private story page and storefront, then record the 45-second story the network will share.'],
              ['Bring three, get three', 'Introduce three businesses you trust and receive introductions from members who need what you do.'],
              ['Measure what it brings', 'Referrals, deals and business generated are confirmed by both sides and shown in My Numbers.'],
            ].map(([t, d]) => <div key={t} className="card step"><div className="num" /><h3>{t}</h3><p className="muted" style={{ margin: 0, color: 'var(--ivory-200)' }}>{d}</p></div>)}
          </div>
        </div>
      </section>

      <section className="section ivory">
        <div className="wrap">
          <div className="eyebrow">Inside the club</div>
          <h2 style={{ marginBottom: 32 }}>Everything a member uses, in one place</h2>
          <div className="grid g3">
            <Feature icon="members" title="Member directory" href="/members">Search by what you need, not by name. Every listing links to a story page.</Feature>
            <Feature icon="community" title="Community" href="/community">Discussions, a member calendar, a member map and leaderboards earned through real activity.</Feature>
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

