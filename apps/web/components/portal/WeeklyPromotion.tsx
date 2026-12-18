import { api } from '@/lib/api';
import { dateParts } from '@/lib/format';
import { CopyLink } from '@/components/portal/CopyLink';

// RR-138 (C21-0163): the published promotion week running today, on Home. Each featured business has its page link and a ready post to copy.
type Week = { id: string; weekStart: string; weekEnd: string; theme: string; note: string | null; businesses: { businessId: string; name: string; slug: string; post: string }[] };
export const weekLabel = (start: string, end: string) => `${dateParts(start + 'T12:00:00').long} to ${dateParts(end + 'T12:00:00').long}`;
export async function WeeklyPromotion() {
  const r = await api<{ week: Week | null }>('/v1/promotions/current');
  if (!r.ok || !r.data.week || !r.data.week.businesses.length) return null;
  const w = r.data.week;
  return (
    <div className="panel" data-testid="weekly-promotion" style={{ marginBottom: 20 }}>
      <h2>This week&apos;s business promotion</h2>
      <p><b>{w.theme}</b> <span className="small muted">{weekLabel(w.weekStart, w.weekEnd)}</span></p>
      {w.note ? <p className="small">{w.note}</p> : null}
      {w.businesses.map(b => <div key={b.businessId} className="row" data-testid="promoted-business" style={{ justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid #eee', padding: '6px 0' }}>
        <b>{b.name}</b><span className="btns"><a className="btn btn-quiet" href={`/m/${b.slug}`}>View page</a><CopyLink text={b.post} label="Copy a post" /></span></div>)}
      <p className="small muted">Share these businesses from your own accounts. Nothing is posted for you.</p>
    </div>
  );
}
