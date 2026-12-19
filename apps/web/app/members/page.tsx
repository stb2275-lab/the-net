import Link from 'next/link';
import { api } from '@/lib/api';
import { initials } from '@/lib/format';
import { Icon } from '@/components/Icon';
import { ApiNotice, Empty, PageHead } from '@/components/Bits';
import { SponsoredSlot } from '@/components/SponsoredSlot';
import { pageMeta } from '@/lib/seo';
import { fullAccess, PREVIEW } from '@/lib/viewer';
import { JoinTeaser } from '@/components/JoinTeaser';

export const metadata = pageMeta('Member directory', 'Search the services, stories and industries of every active THE NET member business in Dallas–Fort Worth.', '/members');
export const dynamic = 'force-dynamic';

export default async function Members({ searchParams }: { searchParams: Promise<{ q?: string; industry?: string; city?: string }> }) {
  const sp = await searchParams;
  const qs = new URLSearchParams({ limit: '48' });
  if (sp.q) qs.set('q', sp.q.slice(0, 120));
  // RR-160 (LP-0022): inside one industry, members who gave the most shares this month come first.
  const byShares = !!(sp.industry && /^\d+$/.test(sp.industry));
  if (byShares) { qs.set('industryId', sp.industry!); qs.set('sort', 'shares'); }
  if (sp.city) qs.set('city', sp.city.slice(0, 80)); // RR-147 (S25-0204): search by location (city or service area).
  const [full, list, inds] = await Promise.all([fullAccess(), api<{ businesses: any[]; nextCursor?: string | null; preview?: { more: boolean } | null }>(`/v1/businesses?${qs}`), api<{ industries: any[] }>('/v1/industries', { auth: false })]);
  const top = inds.ok ? inds.data.industries.filter(i => !i.parentId) : [];
  const indName = (id: number) => inds.ok ? inds.data.industries.find(i => i.id === id)?.name : undefined;
  const chip = (id?: string) => { const p = new URLSearchParams(); if (sp.q) p.set('q', sp.q); if (sp.city) p.set('city', sp.city); if (id) p.set('industry', id); const s = p.toString(); return `/members${s ? `?${s}` : ''}`; };
  return (
    <>
      <PageHead eyebrow="Member directory" title="Find a member by what you need" lede="Not by name. Search the services, stories and industries of every active member business." />
      <section className="section tight">
        <div className="wrap">
          <form className="search" action="/members" role="search">
            <input name="q" defaultValue={sp.q ?? ''} placeholder="What do you need? Try roof, insurance, catering" aria-label="What do you need" />
            <input name="city" defaultValue={sp.city ?? ''} placeholder="City or area" aria-label="Location" style={{ maxWidth: 220 }} />
            {sp.industry ? <input type="hidden" name="industry" value={sp.industry} /> : null}
            <button className="btn btn-dark" type="submit"><Icon name="search" size={16} />Search</button>
          </form>
          <div className="chips" aria-label="Industries">
            <Link className="chip" href={chip()} aria-current={!sp.industry ? 'true' : undefined}>All industries</Link>
            {top.map(i => <Link key={i.id} className="chip" href={chip(String(i.id))} aria-current={sp.industry === String(i.id) ? 'true' : undefined}>{i.name}</Link>)}
          </div>
          {!list.ok ? <ApiNotice error={list} /> : list.data.businesses.length === 0 ? (
            <Empty title={sp.q || sp.industry || sp.city ? 'No member matches that yet' : 'The directory opens with the founding members'} action={{ href: '/join', label: 'Apply for membership' }}>
              Only approved, active members are listed. Try a broader word or another industry.
            </Empty>
          ) : (
            <>{byShares ? <p className="small" data-testid="share-sort-note">Members who gave the most shares this month come first in this industry. A share is a post about another member, on THE NET or on social media. <Link href="/scoreboard">See the Share Scoreboard</Link></p> : null}
            <div className="grid g2">
              {list.data.businesses.slice(0, full ? undefined : PREVIEW.members).map(b => (
                <Link key={b.id} href={`/m/${b.slug}`} className="card member">
                  <div className="avatar">{initials(b.name)}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <b>{b.name}</b>
                    <div className="small muted">{[b.city, b.region].filter(Boolean).join(', ')}</div>
                    <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {indName(b.primaryIndustryId) ? <span className="tag">{indName(b.primaryIndustryId)}</span> : null}
                      {b.verified ? <span className="tag gold">Verified</span> : null}
                      {byShares && b.sharesGiven > 0 ? <span className="tag" data-testid="shares-given">{b.sharesGiven === 1 ? '1 share' : `${b.sharesGiven} shares`} given this month</span> : null}
                    </div>
                  </div>
                  <span className="avatar" style={{ width: 40, height: 40, background: 'transparent', color: 'var(--gold-700)' }}><Icon name="play" size={16} /></span>
                </Link>
              ))}
            </div>
            {!full && (list.data.preview?.more || list.data.businesses.length > PREVIEW.members) ? <JoinTeaser title="That's just the first few">Members see the whole directory, every search result and who does what across Dallas–Fort Worth. Join and you're in it too.</JoinTeaser> : null}</>
          )}
          {byShares ? null : <p className="small muted" style={{ marginTop: 24 }}>Pick an industry to see the members who gave the most shares this month first.</p>}
        </div>
      </section>
      <SponsoredSlot slot="directory_footer" />
    </>
  );
}
