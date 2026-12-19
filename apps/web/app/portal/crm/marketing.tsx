import Link from 'next/link';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { Act, Btn, Field, Pick, Tag } from '@/components/portal/Kit';
import { ApiNotice } from '@/components/Bits';
import { CampaignRehearsals } from './rehearsals';
import { MessageReadiness } from './readiness';

type Campaign = { id: string; name: string; channel: string; spentCents: number | null; impressions: number | null; adClicks: number | null; trackedClicks: number; leads: number; won: number; wonValueCents: number; costPerLeadCents: number | null; wonValueToSpend: number | null };
type Plan = { id: string; month: string; objective: string; channel: string; budgetCents: number; leadGoal: number; status: string };
const human = (s: string) => s.replace(/_/g, ' ');

// Marketing returns for one business: campaigns with hand-entered spend, leads and won deals, lead sources and a monthly plan.
export async function MarketingTab({ bizId }: { bizId: string }) {
  const base = `/v1/crm/${bizId}/marketing`, back = '/portal/crm?tab=marketing';
  const [r, contacts] = await Promise.all([
    api<{ campaigns: Campaign[]; plan: Plan[]; sources: { source: string; contacts: number }[]; definitions: string }>(base),
    api<{ contacts: { id: string; firstName: string | null; lastName: string | null; email: string | null; sourceDetail: string | null }[] }>(`/v1/crm/${bizId}/contacts?limit=200`),
  ]);
  if (!r.ok) return <ApiNotice error={r} />;
  const d = r.data;
  const name = (c: any) => [c.firstName, c.lastName].filter(Boolean).join(' ') || c.email || 'Contact';
  return (
    <>
      <div className="btns" style={{ marginBottom: 12 }}>
        <a className="btn btn-line" href={`/api/crm/${bizId}/marketing?section=campaigns`}>Download campaign returns CSV</a>
        <a className="btn btn-line" href={`/api/crm/${bizId}/marketing?section=plan`}>Download marketing plan CSV</a>
        <a className="btn btn-line" href={`/api/crm/${bizId}/marketing?section=sources`}>Download lead sources CSV</a>
      </div>
      <MessageReadiness bizId={bizId} />
      <CampaignRehearsals bizId={bizId} campaigns={d.campaigns.map(c => ({ id: c.id, name: c.name }))} />
      <div className="panel" data-testid="marketing-returns"><h2>Campaign returns</h2><p className="small muted">{d.definitions}</p>
        {!d.campaigns.length ? <p className="muted">No campaigns yet. <Link href="/portal/crm?tab=social">Create a campaign link in Social</Link>.</p> : d.campaigns.map(c => (
          <div key={c.id} className="panel" style={{ marginTop: 12 }} data-campaign={c.name}><h3>{c.name} <Tag>{human(c.channel)}</Tag></h3>
            <div className="grid g3">
              <div className="row"><span>Tracked clicks</span><b>{c.trackedClicks}</b></div>
              <div className="row"><span>Leads</span><b>{c.leads}</b></div>
              <div className="row"><span>Won deals</span><b>{c.won}</b></div>
              <div className="row"><span>Won deal value</span><b>{money(c.wonValueCents)}</b></div>
              <div className="row"><span>Spend</span><b>{c.spentCents == null ? 'Not entered' : money(c.spentCents)}</b></div>
              <div className="row"><span>Cost per lead</span><b>{c.costPerLeadCents == null ? 'Not available' : money(c.costPerLeadCents)}</b></div>
              <div className="row"><span>Ad impressions</span><b>{c.impressions ?? 'Not entered'}</b></div>
              <div className="row"><span>Ad clicks</span><b>{c.adClicks ?? 'Not entered'}</b></div>
              <div className="row"><span>Won value for each dollar spent</span><b>{c.wonValueToSpend == null ? 'Not available' : money(Math.round(c.wonValueToSpend * 100))}</b></div>
            </div>
            <Act path={`${base}/campaigns/${c.id}`} method="PUT" back={back}><div className="grid g3">
              <Field label="Lifetime ad spend (USD)" name="spendCents:c" type="number" min={0} step="0.01" required defaultValue={c.spentCents == null ? '' : c.spentCents / 100} />
              <Field label="Ad impressions" name="impressions:n" type="number" min={0} required defaultValue={c.impressions ?? ''} />
              <Field label="Ad clicks" name="adClicks:n" type="number" min={0} required defaultValue={c.adClicks ?? ''} /></div><Btn kind="line">Save ad figures</Btn></Act>
          </div>))}
      </div>
      <div className="grid g2">
        <Act path={`/v1/crm/${bizId}/contacts/{contactId}`} method="PATCH" back={back} className="panel"><h2>Assign a contact to a campaign</h2>
          <p className="small muted">The contact and its deals then count for that campaign.</p>
          <Pick label="Contact" name="contactId" required options={contacts.ok ? contacts.data.contacts.map(c => [c.id, name(c)]) : []} />
          <Pick label="Campaign" name="sourceDetail" required options={d.campaigns.map(c => [`campaign:${c.id}`, c.name])} />
          <Btn>Assign</Btn></Act>
        <div className="panel"><h2>Lead sources</h2>{d.sources.length ? d.sources.map(s => <div className="row" key={s.source}><span>{human(s.source)}</span><b>{s.contacts}</b></div>) : <p className="muted">No contacts yet.</p>}</div>
      </div>
      <div className="grid g2">
        <Act path={`${base}/plan`} back={back} className="panel"><h2>Add to the marketing plan</h2>
          <Field label="Month" name="month" type="month" required /><Field label="Objective" name="objective" required />
          <Pick label="Channel" name="channel" required options={['Social', 'Email', 'Member events', 'Member texts (test mode)', 'Referrals', 'Search ads', 'Print', 'Other']} />
          <Field label="Budget (USD)" name="budgetCents:c" type="number" min={0} step="0.01" defaultValue={0} required /><Field label="Lead goal" name="leadGoal:n" type="number" min={0} defaultValue={0} required />
          <Btn>Add plan item</Btn></Act>
        <div className="panel" data-testid="marketing-plan"><h2>Monthly plan</h2>{d.plan.length ? d.plan.map(p => (
          <div key={p.id} className="row"><div><b>{new Date(p.month + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })}: {p.objective}</b>
            <div className="small muted">{p.channel} · {money(p.budgetCents)} budget · goal {p.leadGoal} leads · {human(p.status)}</div></div>
            <Act path={`${base}/plan/${p.id}`} method="PATCH" back={back} inline><Pick label="Status" name="status" required defaultValue={p.status} options={[['planned', 'Planned'], ['active', 'Active'], ['completed', 'Completed'], ['canceled', 'Canceled']]} /><Btn kind="line">Update</Btn></Act></div>
        )) : <p className="muted">Add monthly objectives to build your marketing calendar.</p>}</div>
      </div>
    </>
  );
}
