import { plural } from '@/lib/format';
import { SpotlightList } from '@/components/SpotlightList';
import { MembersOnlyLine, membersOnlyCount } from '@/components/MembersOnlyEvents';
import Link from 'next/link';
import { Fragment } from 'react';
import { api } from '@/lib/api';
import { Icon } from '@/components/Icon';
import { Empty, Feature } from '@/components/Bits';
import { EventRow } from '@/components/EventRow';
import { currentUser } from '@/lib/api';
import { HeroJoin } from './HeroJoin';
import { HomeFind, HomeProducts, HomePosts, HomeStories, HomeCommunities } from '@/components/HomeDiscover';
import { SponsoredSlot } from '@/components/SponsoredSlot';
import { pageMeta } from '@/lib/seo';

export const dynamic = 'force-dynamic';
const HOME_TITLE = 'THE NET | The Dallas–Fort Worth business network ecosystem';
export const metadata = pageMeta(HOME_TITLE, "A business network ecosystem where Dallas–Fort Worth members place each other on their platforms and in front of each other's audiences.", '/', { title: { absolute: HOME_TITLE } });

export default async function Home() {
  const [events, members, inds, me, refs, hlR, secR] = await Promise.all([
    api<{ events: any[] }>('/v1/events?limit=12', { auth: false }),
    api<{ businesses: any[] }>('/v1/businesses?limit=3&verifiedOnly=true', { auth: false }),
    api<{ industries: { id: number; name: string; parentId: number | null }[] }>('/v1/industries', { auth: false }),
    currentUser(),
    api<{ referrers: { id: string; name: string; city: string | null }[] }>('/v1/referral-leaders/referrers', { auth: false }),
    api<{ events: Record<string, any> }>('/v1/referral-leaders/highlights/by-event', { auth: false }),
    api<{ sections: { key: string; visible: boolean; heading: string }[] }>('/v1/site/homepage', { auth: false }),
  ]);
  const revR = await api<{ network: { amountCents: number | null; reports: number; businesses: number; shownFrom: number } }>('/v1/revenue-reports/network', { auth: false });
  const rev = revR.ok ? revR.data.network : null;
  const membersOnly = await membersOnlyCount();
  const hl = hlR.ok ? hlR.data.events : {};
  const industries = inds.ok ? inds.data.industries.filter(i => !i.parentId).map(i => ({ id: i.id, name: i.name })) : [];
  const next = events.ok ? events.data.events.filter(e => e.status !== 'canceled').slice(0, 2) : [];
  const featured = members.ok ? members.data.businesses : [];
  // RR-102: the administrators' homepage settings decide which sections show, in what order, with what heading.
  const DEFAULT_ORDER = ['tally', 'spotlight', 'members', 'find', 'products', 'posts', 'stories', 'communities', 'events', 'how', 'features', 'join'];
  const sections = secR.ok ? secR.data.sections : DEFAULT_ORDER.map(key => ({ key, visible: true, heading: '' }));
  const heads = new Map(sections.map(x => [x.key, x.heading]));
  const h = (k: string) => heads.get(k) || ({ tally: 'What members have made from each other', members: 'Our members', events: 'Coming up', how: 'How joining works',
    features: 'What you get as a member', join: 'Ready to join', spotlight: 'Spotlight of the Month', find: 'Look up a member',
    products: 'What members sell', posts: 'Latest from members', stories: 'Member wins', communities: 'Members in your line of work' } as Record<string, string>)[k];
  const blocks: Record<string, React.ReactNode> = {
    tally: <>
      <section className="section tight revenue-tally" aria-labelledby="tally-title" data-testid="revenue-tally">
        <div className="wrap" style={{ textAlign: 'center' }}>
          <div className="eyebrow">Member-to-Member Revenue</div>
          <h2 id="tally-title">{h('tally')}</h2>
          {rev && rev.amountCents != null
            ? <p className="tally-figure">{(rev.amountCents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })}</p>
            : <p className="tally-figure tally-wait">Total shows after {rev?.shownFrom ?? 3} reports</p>}
          <p className="small muted">{rev && rev.amountCents != null ? `That's what ${plural(rev.businesses, 'member business', 'member businesses')} told us they made from people they met here. We add it up as reported.`
            : `When members do business with people they met here, they tell us what it was worth. We start showing the total once ${rev?.shownFrom ?? 3} businesses have reported.`}</p>
        </div>
      </section>
    </>,
    spotlight: <SpotlightList home heading={h('spotlight')} />,
    members: <>
      <section className="section ivory">
        <div className="wrap">
          <div className="head"><div><div className="eyebrow">Directory</div><h2>{h('members')}</h2></div><Link className="btn btn-line" href="/members">All members</Link></div>
          {featured.length ? (
            <div className="grid g3">
              {featured.map(b => (
                <Link key={b.id} className="card" href={`/m/${b.slug}`}>
                  <h3>{b.name}</h3><p className="small muted" style={{ margin: 0 }}>{[b.city, b.region].filter(Boolean).join(', ')}</p>
                </Link>
              ))}
            </div>
          ) : <Empty title="Member videos show up here">Every member records a 45-second video about their business. The newest three go here.</Empty>}
        </div>
      </section>
    </>,
    find: <HomeFind heading={h('find')} />,
    products: <HomeProducts heading={h('products')} />,
    posts: <HomePosts heading={h('posts')} />,
    stories: <HomeStories heading={h('stories')} />,
    communities: <HomeCommunities heading={h('communities')} />,
    events: <>
      <section className="section">
        <div className="wrap">
          <div className="head"><div><div className="eyebrow">Next up</div><h2>{h('events')}</h2></div><Link className="btn btn-line" href="/events">All events</Link></div>
          {next.length ? <div className="grid g2">{next.map(e => <EventRow key={e.id} e={e} highlight={hl[e.id]} />)}</div>
            : membersOnly ? null : <Empty title={events.ok ? 'Nothing on the calendar yet' : 'The calendar is not loading right now'}>Mixers, showcases, ribbon cuttings and workshops go here once they're posted.</Empty>}
          <MembersOnlyLine count={membersOnly} />
        </div>
      </section>
    </>,
    how: <>
      <section className="section dark">
        <div className="wrap">
          <div className="eyebrow">How it works</div>
          <h2 style={{ marginBottom: 36 }}>{h('how')}</h2>
          <ol className="grid g4 how-steps">
            {[
              ['Apply and pay', 'Tell us about you and your business, then pay your first dues. A real person reads every application.'],
              ['Set up your page', 'Put up your page and your storefront, then record a short video about what you do. We share it around.'],
              ['Bring three, get three', "Introduce three businesses you trust. Members who need what you do get introduced to you."],
              ['Tell us what it made you', 'When a deal comes from someone you met here, report it. We keep a running total on the site.'],
            ].map(([t, d], i) => <li key={t} className="card how-step"><div className="num" aria-hidden="true">{i + 1}</div><h3>{t}</h3><p>{d}</p></li>)}
          </ol>
          <div style={{ marginTop: 32 }}><Link className="btn btn-gold" href="/join">Apply for membership</Link></div>
        </div>
      </section>
    </>,
    features: <>
      <section className="section ivory">
        <div className="wrap">
          <div className="eyebrow">Inside</div>
          <h2 style={{ marginBottom: 32 }}>{h('features')}</h2>
          <div className="grid g3">
            <Feature icon="members" title="Member directory" href="/members">Search by what you need, not by name. Every member has their own page.</Feature>
            <Feature icon="community" title="Community" href="/community">Talk shop with other members, see who is close by on the map, and check the member calendar.</Feature>
            <Feature icon="academy" title="Academy" href="/academy">Classes on funding, contracting, grants, sales and AI, taught by members and partners.</Feature>
            <Feature icon="exchange" title="Business Exchange" href="/exchange">Member storefronts, the Business Wanted board, and trading services with each other.</Feature>
            <Feature icon="crm" title="Private CRM">Your contacts, deals, campaigns and follow-ups. Nobody else sees them.</Feature>
            <Feature icon="impact" title="Economic impact" href="/impact">What members say they've made from deals with each other, added up for anyone to see.</Feature>
          </div>
        </div>
      </section>
    </>,
    join: <>
      <section className="section dark" style={{ textAlign: 'center' }}>
        <div className="wrap narrow">
          <div className="eyebrow">Membership</div>
          <h2>{h('join')}</h2>
          <p className="lede" style={{ margin: '0 auto 28px' }}>Membership is paid. Apply, pay your first dues, and someone from the membership office looks over your application.</p>
          <Link className="btn btn-gold" href="/join">Apply now</Link>
        </div>
      </section>
    </>,
  };
  return (
    <>
      <section className="dark hero hero-event">
        <div className="wrap">
          <div className="hero-copy hero-copy-join">
            <div className="hj-head">
              <div className="eyebrow">Dallas–Fort Worth</div>
              <h1>DFW business owners who <em>work together</em> and send each other business.</h1>
            </div>
            {me ? (
              <aside className="hero-join" aria-labelledby="hero-join-title">
                <div className="eyebrow">Welcome back</div>
                <h2 id="hero-join-title">Your portal</h2>
                <p className="small hero-join-note">Your referrals, messages, contacts and revenue reports are all in there.</p>
                <Link className="btn btn-gold btn-block" href="/portal">Go to my portal <Icon name="arrow" size={16} /></Link>
              </aside>
            ) : <HeroJoin industries={industries} referrers={refs.ok ? refs.data.referrers : []} />}
            <figure className="hero-photo hj-photo" data-testid="hero-photo">
              <img src="/img/the-net-networking-event.webp" srcSet="/img/the-net-networking-event-960.webp 960w, /img/the-net-networking-event.webp 1680w" sizes="(max-width: 900px) 100vw, 680px"
                alt="Members shake hands at a THE NET business networking evening event overlooking the Dallas skyline at night" width={1680} height={944} fetchPriority="high" />
            </figure>
            <div className="hj-lede">
              <p className="lede">THE NET is a group of Dallas–Fort Worth business owners who put each other in front of their customers. We host events together, have each other on our shows, recommend each other's products and share each other's posts. When one of us gets in front of a crowd, the rest of us come along.</p>
              <div className="actions">
                <Link className="btn btn-line" href="/members">Find a member</Link>
                {me ? null : <Link className="btn btn-line" href="/login">Member login</Link>}
              </div>
            </div>
          </div>
        </div>
      </section>
      {/* Steven, 19 Dec 2026: collaboration is the core theme of THE NET, so it leads the home page right under the hero and cannot be switched off. */}
      <section className="section ivory collab" aria-labelledby="collab-title" data-testid="home-collaborate">
        <div className="wrap">
          <div className="eyebrow">What we do</div>
          <h2 id="collab-title">We don't just trade business cards. We work together.</h2>
          <p className="lede" style={{ marginBottom: 28 }}>Here is what that looks like week to week.</p>
          <div className="grid g3">
            <Feature icon="calendar" title="Host events together" href="/events">Planning an event? Ask other members to co-host. They bring their people and you bring yours.</Feature>
            <Feature icon="mic" title="Get on each other's shows" href="/spotlight">Have a member on your podcast or live, or go on theirs. Every month we put one member in the Spotlight.</Feature>
            <Feature icon="exchange" title="Recommend each other" href="/products">Put another member's product or service on your own page so your customers see it too.</Feature>
            <Feature icon="community" title="Share each other's posts" href="/scoreboard">Share a member's post with your followers. Every share shows up on the public Share Scoreboard.</Feature>
            <Feature icon="members" title="Send referrals" href="/members">When someone needs what a member does, send them over. Bring three businesses in and you get introductions back.</Feature>
            <Feature icon="crm" title="Take on work together" href="/community">Team up in a shared room to bid on a job, teach a class or run a project.</Feature>
          </div>
          <div className="grid g2" style={{ marginTop: 28 }} data-testid="home-programs">
            <Feature icon="academy" title="Incubator" href="/incubator">New and young business owners train with members who volunteer, get a mentor and graduate.</Feature>
            <Feature icon="members" title="Tax Credit Workforce" href="/workforce">Thinking about hiring someone with a record? See the tax credit, the free bond and who will send you good people.</Feature>
          </div>
        </div>
      </section>
      {sections.filter(x => x.visible && blocks[x.key]).map(x => <Fragment key={x.key}>{blocks[x.key]}</Fragment>)}
      <SponsoredSlot slot="home" />
    </>
  );
}


