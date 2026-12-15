import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Flash, Tag, human } from '@/components/portal/Kit';

type Item = { targetType: string; targetId: string; reports: number; reasons: string[]; firstReportedAt: string; reportIds: string[] };
const STATUSES = ['open', 'investigating', 'actioned', 'dismissed'];
const ACTIONS: [string, string][] = [['dismiss', 'Dismiss the reports'], ['warn', 'Warn the author'], ['remove', 'Remove the content'], ['restore', 'Restore the content'], ['suspend_user', 'Suspend the person'], ['suspend_business', 'Suspend the business']];

export default async function Moderation({ searchParams }: { searchParams: Promise<Awaited<SP> & { status?: string }> }) {
  const sp = await searchParams;
  await portalContext('/portal/moderation');
  const status = STATUSES.includes(sp.status ?? '') ? sp.status! : 'open';
  const back = `/portal/moderation?status=${status}`;
  const [q, listings] = await Promise.all([api<{ items: Item[] }>(`/v1/moderation/queue?status=${status}`), api<{ listings: any[] }>('/v1/listings/moderation/queue')]);
  const denied = !q.ok && (q.status === 401 || q.status === 403);
  return (
    <>
      <Title sub="Reports from members about posts, comments, listings, pages and people. Every decision needs a reason and is written to the audit log.">Moderation queue</Title>
      <Flash sp={sp} />
      <nav className="chips">{STATUSES.map(s => <a key={s} className="chip" aria-current={s === status ? 'true' : undefined} href={`/portal/moderation?status=${s}`}>{human(s)}</a>)}</nav>
      {denied ? <Empty title="Not available to your role">The queue opens for moderators with two-step sign-in turned on.</Empty> : !q.ok ? <ApiNotice error={q} /> : !q.data.items.length ? <Empty title="Nothing in this queue" /> : q.data.items.map(i => (
        <div key={i.targetType + i.targetId} className="panel"><h3>{human(i.targetType)} <Tag gold>{i.reports} {i.reports === 1 ? 'report' : 'reports'}</Tag></h3>
          <div className="small muted">First reported {dateParts(i.firstReportedAt).long} · reasons: {i.reasons.map(human).join(', ')} · item {i.targetId.slice(0, 8)}</div>
          {status === 'open' || status === 'investigating' ? <Act path="/v1/moderation/actions" back={back}>
            <input type="hidden" name="targetType" value={i.targetType} /><input type="hidden" name="targetId" value={i.targetId} />
            {i.reportIds.map(id => <input key={id} type="hidden" name="reportIds:a" value={id} />)}
            <div className="grid g3"><Pick label="Decision" name="action" required options={ACTIONS} /><Field label="Reason (shared with the author)" name="reason" required /><div style={{ alignSelf: 'end' }}><Btn>Record decision</Btn></div></div>
          </Act> : null}
        </div>))}
      {listings.ok && listings.data.listings?.length ? <div className="panel"><h2>Storefront items waiting for review</h2>{listings.data.listings.map(l => (
        <div key={l.id} className="row"><div><b>{l.name}</b><div className="small muted">{l.businessName} · {human(l.kind)}</div></div>
          <div className="btns">{(['publish', 'reject'] as const).map(d => <Act key={d} path={`/v1/listings/${l.id}/moderate`} back={back}><input type="hidden" name="decision" value={d} /><input name="note" required minLength={3} placeholder="Note" aria-label="Note" /><Btn kind={d === 'publish' ? 'gold' : 'quiet'}>{d === 'publish' ? 'Approve and publish' : 'Reject'}</Btn></Act>)}</div></div>))}</div> : null}
    </>
  );
}
