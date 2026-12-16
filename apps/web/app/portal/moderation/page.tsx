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
  const [q, listings, gal] = await Promise.all([api<{ items: Item[] }>(`/v1/moderation/queue?status=${status}`), api<{ listings: any[] }>('/v1/listings/moderation/queue'), api<{ clips: any[]; restrictions: any[]; log: any[] }>('/v1/spotlight/gallery/moderation')]);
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
      {gal.ok ? <div className="panel" id="event-gallery"><h2>Event Gallery</h2>
        <p className="small muted">Clips post right away with no approval. Take a clip down or stop a business from posting clips when needed. The business is told the reason, and every step is logged.</p>
        {gal.data.restrictions.length ? <><h3>Businesses stopped from posting clips</h3>{gal.data.restrictions.map(r => (
          <div key={r.id} className="row"><div><b>{r.business}</b><div className="small muted">Since {dateParts(r.at).long} · {r.reason}</div></div>
            <Act path={`/v1/spotlight/gallery/restrictions/${r.id}/lift`} back={back + '#event-gallery'}><input name="reason" required minLength={5} placeholder="Reason for lifting" aria-label="Reason for lifting" /><Btn kind="line">Lift</Btn></Act></div>))}</> : null}
        <h3>Posted clips</h3>{!gal.data.clips.length ? <p className="muted">No clips posted yet.</p> : gal.data.clips.map(c => (
          <div key={c.id} className="row"><div><a href={c.url} target="_blank" rel="noopener noreferrer"><b>{c.title}</b></a> {c.takenDown ? <Tag gold>Taken down</Tag> : null}
            <div className="small muted">{c.business.name}{c.takenDown ? ` · ${c.takenDown.reason}` : ''}</div></div>
            <div className="btns">{c.takenDown
              ? <Act path={`/v1/spotlight/gallery/clips/${c.id}/restore`} back={back + '#event-gallery'}><input name="reason" required minLength={5} placeholder="Reason for restoring" aria-label="Reason for restoring" /><Btn kind="line">Restore</Btn></Act>
              : <Act path={`/v1/spotlight/gallery/clips/${c.id}/take-down`} back={back + '#event-gallery'}><input name="reason" required minLength={5} placeholder="Reason for taking it down" aria-label="Reason for taking it down" /><Btn kind="quiet">Take down</Btn></Act>}
              {!gal.data.restrictions.some(r => r.businessId === c.business.id) ? <Act path="/v1/spotlight/gallery/restrictions" back={back + '#event-gallery'}><input type="hidden" name="businessId" value={c.business.id} /><input name="reason" required minLength={5} placeholder="Reason for stopping clip posts" aria-label="Reason for stopping clip posts" /><Btn kind="quiet">Stop this business posting clips</Btn></Act> : null}</div></div>))}
        {gal.data.log.length ? <><h3>Gallery log</h3>{gal.data.log.slice(0, 30).map((l, n) => (
          <div key={n} className="small">{dateParts(l.at).long} · {human(l.action)} · {l.clip ?? l.business} · {l.by ?? 'Administrator'} · {l.reason}</div>))}</> : null}
      </div> : null}
    </>
  );
}
