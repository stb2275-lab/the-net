import Link from 'next/link';
import { PageHead } from '@/components/Bits';
import { ShareExplained } from '@/components/ShareExplained';
import { api } from '@/lib/api';
import { pageMeta } from '@/lib/seo';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta('Share Scoreboard', 'Who shared the most fellow member businesses this month.', '/scoreboard');

const monthName = (m: string) => new Date(`${m.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

// RR-93: the Share Scoreboard for every visitor. Member businesses ranked by how many other members they shared this month.
export default async function PublicScoreboard() {
  const r = await api<{ month: string; leaders: { name: string; slug: string; given: number; membersFeatured: number; received: number }[] }>('/v1/spotlight/scoreboard/public', { auth: false });
  return (
    <>
      <PageHead eyebrow="Share Scoreboard" title="Members putting each other in front of their audiences" lede="Who shared the most fellow member businesses this month." />
      <section className="section">
        <div className="wrap" style={{ maxWidth: 860 }}>
          <ShareExplained />
          {!r.ok ? <div className="notice">The scoreboard cannot be loaded right now.</div> : (
            <div className="panel" data-testid="public-scoreboard"><h2>Leaders for {monthName(r.data.month)}</h2>
              {r.data.leaders.length ? r.data.leaders.map((l, i) => (
                <div key={l.slug} className="row" data-testid="leader"><div><b>{i + 1}. <Link href={`/m/${l.slug}`}>{l.name}</Link></b>
                  <div className="small muted">{l.membersFeatured} {l.membersFeatured === 1 ? 'member' : 'members'} featured · {l.received} {l.received === 1 ? 'share' : 'shares'} received</div></div>
                  <b title="Shares given">{l.given} {l.given === 1 ? 'share' : 'shares'}</b></div>
              )) : <p className="muted">No shares recorded this month yet.</p>}
            </div>)}
          <div className="row" style={{ justifyContent: 'flex-start', gap: 12, marginTop: 16 }}>
            <a className="btn btn-gold" href="/login?next=/portal/scoreboard">Record a share in the member portal</a>
            <a className="btn btn-line" href="/join">Not a member yet: apply for membership</a>
          </div>
        </div>
      </section>
    </>
  );
}
