import Link from 'next/link';
import { api } from '@/lib/api';
import { initials } from '@/lib/format';
import { Title, MembersLine } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';

export default async function Database({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const [r, can] = await Promise.all([api<{ businesses: any[] }>(`/v1/businesses?limit=50${q ? `&q=${encodeURIComponent(q.slice(0, 120))}` : ''}`), api<{ manage: boolean }>('/v1/spotlight/features/can')]);
  const spot = can.ok && can.data.manage;
  return (
    <>
      <Title sub="Find members to support this month and feature them in your posts.">Member Database</Title>
      <MembersLine />
      <form className="search" style={{ marginBottom: 20 }}><input name="q" defaultValue={q ?? ''} placeholder="Search members" aria-label="Search members" /><button className="btn btn-dark">Search</button></form>
      <div className="panel">
        {!r.ok ? <ApiNotice error={r} /> : r.data.businesses.length ? r.data.businesses.map(b => (
          <div key={b.id} className="row">
            <div className="member"><div className="avatar" style={{ width: 44, height: 44, fontSize: 16 }}>{initials(b.name)}</div><div><b>{b.name}</b><div className="small muted">{[b.city, b.region].filter(Boolean).join(', ')}</div></div></div>
            <div style={{ display: 'flex', gap: 8 }}><Link className="btn btn-gold" href={`/m/${b.slug}`}>View page and share</Link><Link className="btn btn-dark" data-testid="db-message" href={`/portal/messages?biz=${b.id}`}>Message</Link>{spot ? <Link className="btn btn-line" data-testid="make-spotlight" href={`/portal/admin?tab=spotlight&business=${b.id}`}>Make Spotlight of the Month</Link> : null}</div>
          </div>
        )) : <Empty title="No members found" />}
      </div>
      <div className="notice" data-testid="your-three">Your three this month: pick three members, open their page and share it or mention them in a post. Shares you record count on the Share Scoreboard.</div>
    </>
  );
}
