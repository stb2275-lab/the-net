import { PageHead } from '@/components/Bits';
import { api } from '@/lib/api';
import { pageMeta } from '@/lib/seo';

export const metadata = pageMeta('Sponsors', 'Sponsor the network where Dallas–Fort Worth businesses grow each other: a presence across the network, a seat at our events and programs, and a monthly report that shows what the sponsorship produced.', '/sponsors');
export const dynamic = 'force-dynamic';

// RR-190 (Steven, 19 December 2026, 03:30 UTC; plan Section 7): the sponsor page leads with why a company sponsors, live network facts,
// the packages the office sets, the monthly report layout and a request for a conversation. The application steps stay lower down.
type Tier = { id: string; key: string; name: string; kind: string; priceCents: number | null; interval: string | null; benefits: string[]; fits: string | null; activeLimit: number | null;
  categoryExclusive: boolean; placements: string[]; introsPerQuarter: number | null; speakingSeats: number | null; spotlightInterviews: number | null; spotsLeft: number | null };
type Facts = { memberBusinesses: number; industries: number; networkEvents: number; spotlightFeatures: number; reportedCents: number };

const REASONS: [string, string][] = [
  ['You reach owners, not just a crowd', 'Every member is a business owner who joined to work with other businesses. Your name shows up where they spend their day here: the home page, the feed, events, the directory, Spotlight, the Academy and the communities.'],
  ['You become part of how members grow each other', "You show up as a partner of the network at our events, in Spotlight interviews and on panels, and inside programs members use. You're part of the collaboration, not a banner off to the side."],
  ['You see the results every month', 'Each month you get a report: how often your placements were seen and clicked, profile visits, inquiries, offers claimed, reach at events you sponsored, introductions made and the business members say they did with you, next to last month and the year so far.'],
  ['You back the next generation of owners', 'You can put your name behind the Incubator, an Academy category or the Tax Credit Workforce program, and see what that program did at the end of each term.'],
  ['You have a person, not a portal', 'Every sponsor has a sponsor manager in our office who delivers your package, sets up introductions with members who said yes to them, and meets with you on a set schedule.'],
];
const REPORT = ['Placements seen', 'Placements clicked', 'Sponsor profile visits', 'Inquiries', 'Member offers claimed', 'Reach at sponsored events', 'Introductions made',
  'Business members reported doing with you (shown once three or more members report)', 'Package delivered so far', 'Compared with last month and the year to date'];
const STEPS: [string, string][] = [
  ['Apply', 'Sign up your business, skip the dues step (every sponsor package includes membership), choose a sponsor package in the member portal and send the application. Questions first? Use the form to talk with the sponsorship office.'],
  ['Receive your agreement', 'The network office reviews the application and places the sponsorship agreement in your portal as a PDF.'],
  ['Sign in the portal', 'An owner or manager of your business opens the agreement and signs it in the portal.'],
  ['Approval', 'The network office approves the signed agreement, your sponsorship starts on its first day and your monthly reports begin.'],
  ['501(c)(3) documents', 'Your 501(c)(3) documents are released in your portal the moment the sponsorship is approved.'],
];
const money = (c: number) => `$${(c / 100).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
const PER: Record<string, string> = { month: 'a month', quarter: 'a quarter', year: 'a year', event: 'per event' };

export default async function Sponsors({ searchParams }: { searchParams: Promise<{ sent?: string; err?: string }> }) {
  const sp = await searchParams;
  const [tiers, current, facts] = await Promise.all([api<{ tiers: Tier[] }>('/v1/spotlight/sponsors/tiers', { auth: false }), api<{ sponsors: any[] }>('/v1/spotlight/sponsors/current', { auth: false }),
    api<Facts>('/v1/spotlight/sponsors/facts', { auth: false })]);
  const tierList = tiers.ok ? tiers.data.tiers : [];
  const sponsorList = current.ok ? current.data.sponsors : [];
  const f = facts.ok ? facts.data : null;
  const factRows: [number, string, string][] = f ? [[f.memberBusinesses, String(f.memberBusinesses), 'member businesses'], [f.industries, String(f.industries), 'industries represented'],
    [f.networkEvents, String(f.networkEvents), 'THE NET events in the last 12 months'], [f.spotlightFeatures, String(f.spotlightFeatures), 'Spotlight features published'],
    [f.reportedCents, money(f.reportedCents), 'in business members reported doing with each other']] : [];
  const shown = factRows.filter(x => x[0] > 0);
  return (
    <>
      <PageHead eyebrow="Sponsors" title="Sponsor the network where businesses grow each other"
        lede="THE NET members put each other in front of their customers, stages and audiences. Sponsors take part in that work as partners, with a presence across the network, a seat at our events and programs, and a monthly report that shows what the sponsorship produced." />
      {shown.length ? <section className="section tight"><div className="wrap"><div className="grid g3" data-testid="sp-facts">{shown.map(([, v, l]) =>
        <div key={l} className="card" style={{ padding: 18 }} data-testid="sp-fact"><div style={{ fontSize: 30, fontFamily: 'var(--serif)' }}>{v}</div><div className="small muted">{l}</div></div>)}</div></div></section> : null}
      <section className="section"><div className="wrap">
        <h2>Why companies sponsor THE NET</h2>
        <div className="grid g2" data-testid="sp-reasons">{REASONS.map(([h, p]) => <div key={h} className="card" style={{ padding: 20 }} data-testid="sp-reason"><b>{h}</b><p className="small" style={{ marginTop: 6 }}>{p}</p></div>)}</div>
      </div></section>
      <section className="section ivory"><div className="wrap">
        <h2>Packages</h2>
        {tierList.length ? <div className="grid g3" data-testid="sp-packages">{tierList.map(t => (
          <div key={t.id} className="card" style={{ padding: 20 }} data-testid="sp-package">
            <b style={{ fontSize: 18 }}>{t.name}</b>
            <div className="small muted">{t.priceCents != null ? `${money(t.priceCents)} ${PER[t.interval ?? ''] ?? ''}` : 'Price on request'}</div>
            {t.fits ? <p className="small" style={{ marginTop: 6 }}><b>Fits:</b> {t.fits}</p> : null}
            <ul className="small" style={{ margin: '8px 0 0 18px' }}>
              {t.categoryExclusive ? <li>One sponsor per business category</li> : null}
              {t.spotlightInterviews ? <li>{t.spotlightInterviews === 1 ? 'One Spotlight interview' : `${t.spotlightInterviews} Spotlight interviews`} a year</li> : null}
              {t.speakingSeats ? <li>{t.speakingSeats === 1 ? 'One speaking or panel seat' : `${t.speakingSeats} speaking or panel seats`} a year</li> : null}
              {t.introsPerQuarter ? <li>Up to {t.introsPerQuarter} introductions a quarter with members who said yes to them</li> : null}
              {t.placements.length ? <li>Shown in: {t.placements.join(', ')}</li> : null}
              {t.benefits.map(b => <li key={b}>{b}</li>)}
              <li>Monthly sponsor report</li>
            </ul>
            <div className="small" style={{ marginTop: 8 }} data-testid="sp-spots">{t.spotsLeft == null ? 'Open' : t.spotsLeft === 0 ? 'Full right now' : t.spotsLeft === 1 ? '1 spot open' : `${t.spotsLeft} spots open`}</div>
          </div>))}</div> : <p className="muted" data-testid="sp-no-packages">The sponsorship office is finishing the packages. Ask us below and we'll walk you through them.</p>}
      </div></section>
      <section className="section"><div className="wrap grid g2">
        <div className="panel" data-testid="sp-report-sample"><h2>What you see every month</h2>
          <p className="small muted">This is the layout of the monthly sponsor report. Every number comes from records on THE NET. Nothing is estimated.</p>
          <div className="rows">{REPORT.map(m => <div key={m} className="row small"><span>{m}</span></div>)}</div></div>
        <div className="panel dark"><div className="eyebrow">Current sponsors</div>
          {sponsorList.length ? sponsorList.map(s => <div key={s.slug} className="row"><a href={`/sponsors/${s.slug}`} style={{ color: 'inherit' }}><b>{s.name}</b></a><span className="small" style={{ color: 'var(--gold-400)' }}>{s.tier}</span></div>)
            : <p style={{ color: 'var(--ivory-200)' }}>Founding sponsor positions are open.</p>}</div>
      </div></section>
      <section className="section ivory" id="talk"><div className="wrap grid g2">
        <div><h2>How to become a sponsor</h2>
          <ol className="sp-steps">{STEPS.map(([h, p], i) => <li key={h} className="sp-step todo"><span className="num">{i + 1}</span><div><b>{h}</b><p className="small">{p}</p></div></li>)}</ol>
          <div className="row" style={{ justifyContent: 'flex-start', gap: 12 }}><a className="btn btn-gold" href="/login?next=/portal/sponsors">Start in the member portal</a><a className="btn btn-line" href="/join">Not a member yet: sign up your business</a></div>
          <p className="small" data-testid="sp-membership-included">Every sponsor package includes a paid membership for your business, so a company does not need to join first. Sign up your business, skip the dues step, and apply to sponsor in the portal. The membership runs as long as the sponsorship.</p></div>
        <div>{sp.sent ? <div className="flash ok" role="status" data-testid="sp-sent">Thanks. The sponsorship office has your request and will reach out.</div> : null}
          {sp.err ? <div className="flash bad" role="alert">{sp.err}</div> : null}
          <form method="post" action="/api/sponsor-inquiry" className="panel" style={{ display: 'grid', gap: 10 }} data-testid="sp-inquiry"><h2>Talk with the sponsorship office</h2>
            <label className="fld"><span>Company</span><input name="company" required maxLength={160} /></label>
            <label className="fld"><span>Your name</span><input name="contactName" required maxLength={120} /></label>
            <label className="fld"><span>Email</span><input name="email" type="email" required /></label>
            <label className="fld"><span>Phone</span><input name="phone" maxLength={40} /></label>
            <label className="fld"><span>Interested in</span><select name="interest" defaultValue=""><option value="">Not sure yet</option>{tierList.map(t => <option key={t.key} value={t.name}>{t.name}</option>)}</select></label>
            <label className="fld"><span>What you want out of it</span><textarea name="message" rows={3} maxLength={2000} /></label>
            <button className="btn btn-gold">Ask for a conversation</button></form></div>
      </div></section>
    </>
  );
}
