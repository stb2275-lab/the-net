import Link from 'next/link';
import { PageHead, Empty, ApiNotice } from '@/components/Bits';
import { api } from '@/lib/api';
import { dateParts } from '@/lib/format';

type O = { id: string; community: string; title: string; issuer: string; level: string | null; number: string | null; sourceUrl: string; dueAt: string | null;
  estValueCents: number | null; summary: string | null; sourceCheckedAt: string };
const LEVEL: Record<string, string> = { federal: 'Federal', state: 'State', county: 'County', city: 'City', school_district: 'School district', transit: 'Transit authority', other: 'Other' };

// RR-100 (S25-0794, S25-0795): open government bids or grants posted in the industry communities, each with its official source and the
// time a moderator last checked that source. Members track bids and save grants from the community page in the member portal.
export async function GovOpps({ kind }: { kind: 'bid' | 'grant' }) {
  const r = await api<{ opportunities: O[] }>(`/v1/communities/public/opportunities?kind=${kind}`, { auth: false });
  const bid = kind === 'bid';
  return (
    <>
      <PageHead eyebrow={bid ? 'Government Bidding' : 'Grant Opportunities'} title={bid ? 'Open government bids' : 'Open grant opportunities'}
        lede={bid ? 'Government solicitations posted in the industry communities, each linked to its official source.' : 'Grant opportunities posted in the industry communities, each linked to its official source.'} />
      <section className="section tight">
        <div className="wrap">
          <div className="notice" style={{ marginBottom: 24 }}>Read the official source before you rely on any detail here. Each listing shows when its source was last checked.</div>
          {!r.ok ? <ApiNotice error={r} /> : r.data.opportunities.length ? r.data.opportunities.map(o => (
            <div key={o.id} className="card" style={{ marginBottom: 16 }} data-testid="public-opportunity">
              <h3>{o.title}</h3>
              <p className="small muted">{o.issuer}{o.level ? ` · ${LEVEL[o.level] ?? o.level}` : ''}{o.number ? ` · ${o.number}` : ''}{o.dueAt ? ` · due ${dateParts(o.dueAt).full} ${dateParts(o.dueAt).time}` : ''}
                {o.estValueCents != null ? ` · estimated $${(o.estValueCents / 100).toLocaleString('en-US')}` : ''}</p>
              {o.summary ? <p className="small">{o.summary}</p> : null}
              <p className="small"><a href={o.sourceUrl} target="_blank" rel="noopener noreferrer">Official source</a> · <span data-testid="public-source-checked">Source checked {dateParts(o.sourceCheckedAt).full} {dateParts(o.sourceCheckedAt).time}</span> · {o.community} community</p>
            </div>
          )) : <Empty title={bid ? 'No open government bids posted' : 'No open grant opportunities posted'}>{bid ? 'Bids' : 'Grants'} appear here when a community moderator posts one with its official source.</Empty>}
          <p className="small muted" style={{ marginTop: 24 }}>Members {bid ? 'track bids in their bidding portal' : 'save grants to the grant agent'} from the <Link href="/communities">industry community</Link> pages.</p>
        </div>
      </section>
    </>
  );
}
