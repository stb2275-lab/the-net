import Link from 'next/link';
import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Flash, Hidden, Tag } from '@/components/portal/Kit';
import { weekLabel } from '@/components/portal/WeeklyPromotion';

// RR-138 (C21-0163): a member business asks to be featured in a weekly business promotion and follows its requests.
const STATUS: Record<string, string> = { requested: 'Asked', featured: 'Featured', withdrawn: 'Withdrawn' };
type R = { canAsk: boolean; weeks: string[]; requests: { id: string; weekStart: string; weekEnd: string; note: string | null; status: string }[] };
const end = (d: string) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 6); return x.toISOString().slice(0, 10); };

export default async function PromotionPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/promotion');
  if (!biz) return <><Title>Weekly Promotion</Title><div className="panel"><p className="muted">Weekly promotion is for member businesses. <Link href="/join">Join THE NET</Link> to take part.</p></div></>;
  const r = await api<R>(`/v1/promotions/requests?businessId=${biz.id}`);
  if (!r.ok) return <><Title>Weekly Promotion</Title><ApiNotice error={r} /></>;
  const open = new Set(r.data.requests.filter(x => x.status !== 'withdrawn').map(x => x.weekStart));
  const weeks = r.data.weeks.filter(w => !open.has(w));
  const back = '/portal/promotion';
  return (
    <>
      <Title sub="Each week the office features up to five member businesses on everyone's Home page, with a ready post members can share. Ask for a week here. Only your business and the office see your requests.">Weekly Promotion</Title>
      <Flash sp={sp} />
      {r.data.canAsk ? <Act path="/v1/promotions/requests" back={back} className="panel"><h2>Ask to be featured</h2><Hidden name="businessId" value={biz.id} />
        <label className="fld"><span>Week (Monday to Sunday, Central time)</span><select name="weekStart" required>{weeks.map(w => <option key={w} value={w}>{weekLabel(w, end(w))}</option>)}</select></label>
        <label className="fld"><span>Note to the office (optional, up to 200 characters)</span><textarea name="note" maxLength={200} rows={2} /></label>
        <Btn>Ask for this week</Btn></Act>
        : <div className="panel"><p className="muted">The owner or a manager of your business asks for a promotion week.</p></div>}
      <div className="panel" data-testid="promotion-requests"><h2>Your requests</h2>
        {r.data.requests.length ? r.data.requests.map(x => <div key={x.id} className="row" data-testid="promotion-request" style={{ justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #eee', padding: '6px 0' }}>
          <span>{weekLabel(x.weekStart, x.weekEnd)} <Tag gold={x.status === 'featured'}>{STATUS[x.status] ?? x.status}</Tag>{x.note ? <span className="small muted"> {x.note}</span> : null}</span>
          {r.data.canAsk && x.status === 'requested' ? <Act path={`/v1/promotions/requests/${x.id}/withdraw`} back={back} inline><Btn kind="quiet">Withdraw</Btn></Act> : null}</div>)
          : <p className="muted">No requests yet.</p>}
      </div>
    </>
  );
}
