import Link from 'next/link';
import { PageHead, Empty, ApiNotice } from '@/components/Bits';
import { api } from '@/lib/api';
import { SponsoredSlot } from '@/components/SponsoredSlot';
import { pageMeta } from '@/lib/seo';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta('Industry Communities', 'Each community gathers member businesses in related industries around their own feed, directory, events, opportunities, discussions, resources, government bids and grants.', '/communities');

// RR-100 (S25-0792): the public page for industry communities. Members join, post and message inside the member portal.
export default async function Communities() {
  const r = await api<{ communities: { slug: string; name: string; description: string | null; industries: string[]; members: number }[] }>('/v1/communities/public', { auth: false });
  return (
    <>
      <PageHead eyebrow="Industry Communities" title="Members working in the same industries" lede="Each community gathers member businesses in related industries around their own feed, directory, events, opportunities, discussions, resources, government bids and grants." />
      <section className="section tight">
        <div className="wrap">
          {!r.ok ? <ApiNotice error={r} /> : r.data.communities.length ? (
            <div className="grid g3" data-testid="public-communities">
              {r.data.communities.map(c => (
                <div key={c.slug} className="card" data-testid="public-community">
                  <h3>{c.name}</h3>
                  <p className="small muted">{c.industries.join(', ')}</p>
                  {c.description ? <p className="small">{c.description}</p> : null}
                  <p className="small">{c.members === 1 ? '1 member' : `${c.members} members`}</p>
                  <Link className="small" href={`/portal/communities/${c.slug}`}>Open in the member portal</Link>
                </div>
              ))}
            </div>
          ) : <Empty title="No communities yet">Communities appear here once the administrators open them.</Empty>}
          <p className="small muted" style={{ marginTop: 24 }}>Joining a community is open to active members. <Link href="/join">Apply for membership</Link></p>
        </div>
      </section>
      <SponsoredSlot slot="communities" />
    </>
  );
}
