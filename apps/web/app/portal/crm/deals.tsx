import Link from 'next/link';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { Stat } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick, Tag, human } from '@/components/portal/Kit';

/** A calendar date such as 2027-03-15 as March 15, 2027 (no time zone shift). */
const closeDay = (v: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(String(v).slice(0, 10) + 'T12:00:00Z'));

/** RR-74: a business's deals by pipeline stage. Add a deal, move it between stages (a lost deal needs a reason), and set the expected close date. */
export async function DealsTab({ bizId, pipelineId }: { bizId: string; pipelineId?: string }) {
  const base = `/v1/crm/${bizId}`;
  const pipes = await api<{ pipelines: any[] }>(`${base}/pipelines`);
  const pid = pipes.ok ? (pipes.data.pipelines.find(p => p.id === pipelineId) ?? pipes.data.pipelines[0])?.id : undefined;
  // RR-148: deals of the chosen pipeline only, with open totals counted by the API over every deal.
  const [opps, contacts] = await Promise.all([api<{ opportunities: any[]; openSummary: { deals: number; valueCents: number; weightedCents: number } }>(`${base}/opportunities${pid ? `?pipelineId=${pid}` : ''}`), api<{ contacts: any[] }>(`${base}/contacts?limit=200`)]);
  if (!pipes.ok) return <ApiNotice error={pipes} />;
  if (!opps.ok) return <ApiNotice error={opps} />;
  const pipe = pipes.data.pipelines.find(p => p.id === pipelineId) ?? pipes.data.pipelines[0];
  if (!pipe) return <div className="panel"><p>No deal pipeline yet. The business owner or a manager opens this tab once to set up the sales pipeline.</p></div>;
  const back = `/portal/crm?tab=deals&pipelineId=${pipe.id}`;
  const deals = opps.data.opportunities.filter(o => o.pipelineId === pipe.id);
  // Each deal is cut to whole cents the same way as the API forecast (value x chance, fraction of a cent dropped); totals come from the API.
  const sum = opps.data.openSummary;
  const value = sum.valueCents;
  const weighted = sum.weightedCents;
  const people = new Map<string, string>((contacts.ok ? contacts.data.contacts : []).map(c => [c.id, [c.firstName, c.lastName].filter(Boolean).join(' ') || c.email || c.phone || 'Contact']));
  const stages: any[] = pipe.stages;
  return (
    <div data-testid="deals-tab">
      {pipes.data.pipelines.length > 1 ? <nav className="chips" aria-label="Pipelines" style={{ marginBottom: 10 }}>{pipes.data.pipelines.map(p => <Link key={p.id} className="chip" aria-current={p.id === pipe.id ? 'true' : undefined} href={`/portal/crm?tab=deals&pipelineId=${p.id}`}>{p.name}</Link>)}</nav> : null}
      <div className="grid g3" style={{ marginBottom: 16 }}>
        <Stat n={sum.deals} label="Open deals" gold />
        <Stat n={money(value)} label="Open deal value (estimate)" />
        <span data-testid="deals-weighted" data-cents={weighted} style={{ display: 'contents' }}><Stat n={money(weighted)} label="Weighted by each stage's chance (estimate)" /></span>
      </div>
      <Act path={`${base}/opportunities`} back={back} className="panel">
        <h2>New deal</h2><input type="hidden" name="pipelineId" value={pipe.id} />
        <div className="grid g4">
          <Field label="Deal name" name="name" required />
          <Pick label="Stage" name="stage" required defaultValue={stages.find(s => !s.terminal)?.key} options={stages.filter(s => !s.terminal).map(s => [s.key, s.name] as [string, string])} />
          <Pick label="Contact" name="contactId" options={[...people.entries()].map(([id, n]) => [id, n] as [string, string])} />
          <Field label="Value in dollars" name="valueCents:c" type="number" min={0} step="0.01" />
        </div>
        <Field label="Expected close" name="expectedClose" type="date" />
        <div className="btns"><Btn>Add deal</Btn></div>
      </Act>
      <div className="grid g3">
        {stages.map(st => {
          const here = deals.filter(o => o.stage === st.key);
          return (
            <div key={st.key} className="panel" data-stage={st.key}>
              <h3>{st.name} <span className="small muted">{here.length}{typeof st.probability === 'number' ? ` · ${st.probability}% chance` : ''}</span></h3>
              {here.length ? here.map(o => (
                <div key={o.id} className="card" data-testid="deal" style={{ marginBottom: 10 }}>
                  <b>{o.name}</b> {o.status !== 'open' ? <Tag gold={o.status === 'won'}>{human(o.status)}</Tag> : null}
                  <div className="small muted">{o.valueCents != null ? money(o.valueCents) : 'No value'}{o.contactId && people.has(o.contactId) ? <> · <Link href={`/portal/crm?contact=${o.contactId}`}>{people.get(o.contactId)}</Link></> : null}{o.expectedClose ? ` · close ${closeDay(o.expectedClose)}` : ''}</div>
                  {o.status === 'lost' && o.lossReason ? <div className="small">Lost: {o.lossReason}</div> : null}
                  {/* RR-85: deals that follow a bid or grant project are updated from there, so the stage form is not offered. */}
                  {o.trackedReferralId ? <div className="small" data-testid="deal-linked">Follows its referral; update it on <Link href="/portal/referrals">Referrals</Link>.</div> :
                  o.govBidId || o.grantProjectId ? <div className="small" data-testid="deal-linked">Follows its {o.govBidId ? 'bid' : 'grant project'}; update it on <Link href={o.govBidId ? '/portal/bids' : `/portal/grants?id=${o.grantProjectId}`}>{o.govBidId ? 'Bids' : 'Grants'}</Link>.</div> :
                  <Act path={`${base}/opportunities/${o.id}`} method="PATCH" back={back}>
                    <Pick label="Move to stage" name="stage" required defaultValue={o.stage} options={stages.map(s => [s.key, s.name] as [string, string])} />
                    <Field label="Reason, if lost" name="lossReason" />
                    <Field label="Expected close" name="expectedClose" type="date" defaultValue={o.expectedClose ? String(o.expectedClose).slice(0, 10) : ''} />
                    <Btn kind="line">Save</Btn>
                  </Act>}
                </div>
              )) : <p className="muted small">No deals in this stage.</p>}
            </div>
          );
        })}
      </div>
      <p className="small muted">Values and stage chances are estimates.</p>
    </div>
  );
}
