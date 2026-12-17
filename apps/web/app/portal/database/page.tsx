import Link from 'next/link';
import { api } from '@/lib/api';
import { initials } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';

export default async function Database({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const [r, can] = await Promise.all([api<{ businesses: any[] }>(`/v1/businesses?limit=50${q ? `&q=${encodeURIComponent(q.slice(0, 120))}` : ''}`), api<{ manage: boolean }>('/v1/spotlight/features/can')]);
  const spot = can.ok && can.data.manage;
  return (
    <>
      <Title>Member Database</Title>
      <form className="search" style={{ marginBottom: 20 }}><input name="q" defaultValue={q ?? ''} placeholder="Search members" aria-label="Search members" /><button className="btn btn-dark">Search</button></form>
      <div className="panel">
        {!r.ok ? <ApiNotice error={r} /> : r.data.businesses.length ? r.data.businesses.map(b => (
          <div key={b.id} className="row">
            <div className="member"><div className="avatar" style={{ width: 44, height: 44, fontSize: 16 }}>{initials(b.name)}</div><div><b>{b.name}</b><div className="small muted">{[b.city, b.region].filter(Boolean).join(', ')}</div></div></div>
            <div style={{ display: 'flex', gap: 8 }}><Link className="btn btn-gold" href={`/m/${b.slug}`}>Support</Link><Link className="btn btn-dark" href={`/portal/feed`}>Message</Link>{spot ? <Link className="btn btn-line" data-testid="make-spotlight" href={`/portal/admin?tab=spotlight&business=${b.id}`}>Make Spotlight of the Month</Link> : null}</div>
          </div>
        )) : <Empty title="No members found" />}
      </div>
      <div className="notice">Your three this month: support three members by featuring them in your posts.</div>
    </>
  );
}
