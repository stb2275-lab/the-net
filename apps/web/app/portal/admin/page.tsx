import { MemberCampaigns } from '@/components/portal/MemberCampaigns';
import { AssociationCRM } from '@/components/portal/AssociationCRM';
import { TestimonialReview } from '@/components/portal/TestimonialReview';
import { IncubatorAdmin } from '@/components/portal/IncubatorAdmin';
import { WorkforceAdmin } from '@/components/portal/WorkforceAdmin';
import { api } from '@/lib/api';
import { portalContext, directory, type SP } from '@/lib/portal';
import { dateParts, money, plural } from '@/lib/format';
import { Stat, Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Check, Flash, Hidden, Tag, Tabs, human } from '@/components/portal/Kit';
import { FREE_REASONS, freeReasonLabel } from '@/lib/free-reasons';
import { LaunchRequests } from '@/components/portal/LaunchRequests';

const TABS: [string, string][] = [['applications', 'Applications'], ['office-crm', 'Membership office CRM'], ['testimonials', 'Testimonials'], ['membership', 'Membership types and drive'], ['courses', 'Course approvals'], ['eic', 'Economic Intelligence Center'], ['industries', 'Industry intelligence'], ['network', 'Network revenue'], ['stats', 'Public statistics'], ['ledger', 'Revenue ledger'],
  ['agents', 'AI agents'], ['calls', 'Calls'], ['spotlight', 'Spotlight and sponsors'], ['contact', 'Contact messages'], ['branding', 'Branding'], ['homepage', 'Homepage sections'], ['promotion', 'Weekly promotion'], ['incubator', 'Incubator'], ['workforce', 'Workforce partners'], ['calendar', 'Publishing calendar'], ['referrals', 'Referral activity'], ['onboarding', 'Onboarding'], ['campaigns', 'Member campaigns'], ['launches', 'Launch calendar'], ['crmperms', 'CRM permissions'], ['approvals', 'Approval workflows'], ['communities', 'Communities, bids and grants'], ['chapters', 'Chapters and partners'], ['deletions', 'Account deletion'], ['privacy', 'Privacy requests'], ['retention', 'Data retention'], ['incidents', 'Security incidents'], ['health', 'System health'], ['controls', 'Controls and audit']];
const LEDGER_CATS = ['dues', 'joining', 'events', 'sponsorship', 'advertising', 'courses', 'donations', 'other'];
const thisMonth = () => new Date().toISOString().slice(0, 7);
const Denied = () => <Empty title="Not available to your role">This section opens for administrators who hold the matching permission and have two-step sign-in turned on.</Empty>;
const guard = (r: { ok: boolean; status?: number }) => !r.ok && (r.status === 403 || r.status === 401);

export default async function Admin({ searchParams }: { searchParams: Promise<Awaited<SP> & { month?: string; feature?: string; status?: string; call?: string }> }) {
  const sp = await searchParams;
  const { me } = await portalContext('/portal/admin');
  const tab = sp.tab ?? 'applications';
  const back = `/portal/admin?tab=${tab}`;
  // RR-196 (click test W-02): a member without an office role sees no admin tab and no admin control, whatever ?tab= says.
  if (!me.adminRoles.length) return (<><Title sub="Administration for THE NET.">Admin console</Title><Denied /></>);
  return (
    <>
      <Title sub="Administration for THE NET. Every action is permission checked on the server and written to the audit log.">Admin console</Title>
      <Flash sp={sp} />
      <Tabs base="/portal/admin" current={tab} tabs={TABS} />
      {tab === 'applications' && <Applications back={back} status={sp.status ?? 'submitted'} />}
      {tab === 'testimonials' && <TestimonialReview back={back} />}
      {tab === 'office-crm' && <AssociationCRM id={sp.id} q={(sp as any).q} stage={(sp as any).stage} renewal={(sp as any).renewal} offset={(sp as any).offset} notesOffset={(sp as any).notesOffset} tasksOffset={(sp as any).tasksOffset} followup={(sp as any).followup} />}
      {tab === 'membership' && <MembershipAdmin back={back} q={(sp as any).q} />}
      {tab === 'courses' && <Courses back={back} />}
      {tab === 'eic' && <Eic back={back} />}
      {tab === 'industries' && <Industries sp={sp as any} />}
      {tab === 'network' && <NetworkRevenue sp={sp as any} />}
      {tab === 'stats' && <Stats back={back} />}
      {tab === 'ledger' && <Ledger back={back} month={sp.month ?? thisMonth()} />}
      {tab === 'agents' && <Agents back={back} />}
      {tab === 'calls' && <Calls back={back} call={sp.call} />}
      {tab === 'spotlight' && <Spotlight back={back} business={(sp as any).business} crmBiz={(sp as any).crmBiz} crmContact={(sp as any).crmContact} />}
      {tab === 'contact' && <ContactInbox back={back} status={sp.status ?? 'new'} />}
      {tab === 'branding' && <Branding back={back} />}
      {tab === 'homepage' && <HomepageSections back={back} />}
      {tab === 'promotion' && <WeeklyPromotionAdmin />}
      {tab === 'incubator' && <IncubatorAdmin back={back} />}
      {tab === 'workforce' && <WorkforceAdmin back={back} />}
      {tab === 'calendar' && <NetworkCalendar month={sp.month} />}
      {tab === 'referrals' && <ReferralActivity month={sp.month} />}
      {tab === 'onboarding' && <Onboarding />}
      {tab === 'campaigns' && <MemberCampaigns back={back} />}
      {tab === 'launches' && <LaunchRequests staff back={back} q={typeof sp.q === 'string' ? sp.q : ''} offset={Math.max(0, Math.min(100000, Math.trunc(Number((sp as { offset?: string }).offset) || 0)))} />}
      {tab === 'crmperms' && <CrmPermissions q={sp.q} />}
      {tab === 'approvals' && <ApprovalWorkflows />}
      {tab === 'health' && <SystemHealth />}
      {tab === 'incidents' && <Incidents status={['open', 'contained', 'resolved', 'closed', 'all'].includes(sp.status ?? '') ? sp.status! : 'active'} incident={(sp as any).incident} />}
      {tab === 'communities' && <CommunitiesAdmin back={back} kind={(sp as any).kind === 'grant' ? 'grant' : 'bid'} status={['open', 'closed', 'withdrawn', 'all'].includes(sp.status ?? '') ? sp.status! : 'open'} />}
      {tab === 'chapters' && <ChaptersAdmin back={back} />}
      {tab === 'deletions' && <Deletions back={back} status={sp.status ?? 'requested'} />}
      {tab === 'privacy' && <PrivacyReview back={back} />}
      {tab === 'retention' && <Retention back={back} sp={sp as any} />}
      {tab === 'controls' && <Controls back={back} />}
    </>
  );
}

async function Applications({ back, status }: { back: string; status: string }) {
  const r = await api<{ applications: any[]; approvalsRequired: number }>(`/v1/admin/applications?status=${status}`);
  if (guard(r)) return <Denied />;
  if (!r.ok) return <ApiNotice error={r} />;
  const here = `${back}&status=${status}`;
  const refunds = await api<{ refunds: any[] }>('/v1/admin/refunds');
  return (
    <>
      {refunds.ok && refunds.data.refunds.length ? <div className="panel" data-testid="refunds-due"><h2>Refunds owed</h2>
        <p className="small muted">Card payments THE NET owes back, such as the first dues of an application that was not approved. Refund each one in Stripe, then record the Stripe refund number here.</p>
        {refunds.data.refunds.map(f => <div key={f.paymentId} className="row" data-testid="refund-row"><div><b>{money(f.amountCents)}</b> to {f.payer}{f.business ? `, ${f.business}` : ''}. {f.reason}</div>
          <Act path={`/v1/admin/refunds/${f.paymentId}/done`} back={here}><Field label="Stripe refund number" name="reference" required placeholder="re_" /><Btn>Record refund</Btn></Act></div>)}</div> : null}
      <nav className="chips">{['submitted', 'under_review', 'approved', 'rejected'].map(s => <a key={s} className="chip" aria-current={s === status ? 'true' : undefined} href={`${back}&status=${s}`}>{human(s)}</a>)}</nav>
      {r.data.applications.length ? r.data.applications.map(a => (
        <div key={a.id} className="panel"><h3>{a.business.name} <Tag gold>{human(a.status)}</Tag></h3>
          <div className="small muted">{a.business.legalName ?? ''}{a.business.city ? ` · ${a.business.city}, ${a.business.region ?? ''}` : ''} · applied {dateParts(a.submittedAt).long} by {a.applicant.name}</div>
          {a.approvedBy?.length ? <p className="small" data-testid="first-approval"><b>Approved by {a.approvedBy.join(', ')}.</b> Waiting for a second administrator ({a.approvedBy.length} of {r.data.approvalsRequired}).</p> : null}
          {a.invitedBy ? <p className="small" data-testid="invited-by"><b>Invited by {a.invitedBy.name}</b>{a.invitedBy.source === 'link' ? ' (invitation link)' : a.invitedBy.source === 'bring_three' ? ' (Bring Three invitation)' : a.invitedBy.source === 'chosen' ? ' (named on the application)' : ''}</p> : null}
          {a.business.services ? <p className="small">{a.business.services}</p> : null}{a.business.website ? <a className="small" href={a.business.website} target="_blank" rel="noopener noreferrer">{a.business.website}</a> : null}
          {a.possibleDuplicates?.length ? <div className="flash err" role="note" data-testid="possible-duplicates"><b>Check before approving: this may be a business or person already in THE NET.</b>
            <ul className="small">{a.possibleDuplicates.map((d: any) => <li key={d.businessId}>{d.name} ({human(d.status)}): {d.reasons.join('; ')}</li>)}</ul>
            <span className="small">One owner may run more than one business. Approve only when this is a different business.</span></div> : null}
          {a.payment?.paid ? <p className="small" data-testid="app-paid"><b>First dues paid by card: {money(a.payment.amountCents)}{a.payment.paidAt ? ` on ${dateParts(a.payment.paidAt).long}` : ''}.</b> Approving starts the membership today for the period paid. Turning it down puts the payment on the refunds list. Stripe test mode.</p>
            : ['submitted', 'under_review'].includes(a.status) ? <p className="small" data-testid="app-unpaid"><b>Not paid yet.</b> Membership is paid, so this applicant joins only by paying on the sign-up page, by paying the office directly, or with a free membership you grant for a reason.</p>
            : a.payment?.payOutside ? <p className="small">Approved to pay the office: {a.payment.payOutside}</p> : null}
          {['submitted', 'under_review'].includes(a.status) ? <>
            {a.payment?.paid ? <div className="btns"><Act path={`/v1/admin/applications/${a.id}/decision`} back={here}><input type="hidden" name="decision" value="approve" /><input name="note" placeholder="Note to the applicant" aria-label="Decision note" /><Btn kind="gold">Approve</Btn></Act></div>
              : <div className="grid g2" data-testid="unpaid-approve">
                <Act path={`/v1/admin/applications/${a.id}/decision`} back={here}><input type="hidden" name="decision" value="approve" />
                  <Field label="How they pay the office" name="payOutside" required placeholder="Such as by check at the office" />
                  <input name="note" placeholder="Note to the applicant" aria-label="Decision note" /><Btn kind="gold">Approve, pays the office</Btn>
                  <p className="small muted">The membership stays approved but not paid until you record the payment under Membership.</p></Act>
                <Act path={`/v1/admin/applications/${a.id}/decision`} back={here}><input type="hidden" name="decision" value="approve" />
                  <Pick label="Why it is free" name="freeCategory" required options={FREE_REASONS} />
                  <Field label="Written reason" name="freeReason" required placeholder="Such as accepted into the spring incubator cohort" />
                  <Field label="Last free day, if any" name="freeUntil" type="date" />
                  <input name="note" placeholder="Note to the applicant" aria-label="Decision note" /><Btn>Approve as a free membership</Btn></Act>
              </div>}
            <div className="btns">{(['under_review', 'reject'] as const).map(d => (
              <Act key={d} path={`/v1/admin/applications/${a.id}/decision`} back={here}><input type="hidden" name="decision" value={d} /><input name="note" placeholder="Note to the applicant" aria-label="Decision note" /><Btn kind="quiet">{d === 'under_review' ? 'Mark under review' : human(d)}</Btn></Act>))}</div>
          </> : null}
        </div>)) : <div className="panel"><p className="muted">No applications in this list.</p></div>}
    </>
  );
}

async function Courses({ back }: { back: string }) {
  const r = await api<{ courses: any[] }>('/v1/classroom/courses?pending=true');
  if (guard(r)) return <Denied />;
  if (!r.ok) return <ApiNotice error={r} />;
  return r.data.courses.length ? (<>{r.data.courses.map(c => (
    <div key={c.id} className="panel"><h3>{c.title} <Tag>{human(c.category)}</Tag></h3><div className="small muted">{c.instructor} · {plural(c.lessons, 'lesson')} · {human(c.access)}</div><p className="small">{c.summary}</p>
      <div className="btns"><a className="btn btn-line" href={`/portal/classroom?id=${c.id}`}>Open course</a>
        <Act path={`/v1/classroom/courses/${c.id}/status`} back={back}><input type="hidden" name="status" value="published" /><Btn>Publish</Btn></Act>
        <Act path={`/v1/classroom/courses/${c.id}/status`} back={back}><input type="hidden" name="status" value="draft" /><Btn kind="quiet">Return to the instructor</Btn></Act></div></div>))}</>)
    : <div className="panel"><p className="muted">No courses waiting for approval.</p></div>;
}

async function Eic({ back }: { back: string }) {
  const r = await api<any>('/v1/economic/center');
  if (guard(r)) return <Denied />;
  if (!r.ok) return <ApiNotice error={r} />;
  const t = r.data.totals[0] ?? { reports: 0, businesses: 0, collectedCents: 0, confirmedCollectedCents: 0, pipelineEstimateCents: 0, disputed: 0, memberToMember: 0 };
  return (
    <>
      <p className="small muted">{r.data.note}</p>
      <div className="grid g4" style={{ marginBottom: 20 }}><Stat n={money(t.confirmedCollectedCents)} label="Confirmed collected" gold /><Stat n={money(t.collectedCents)} label="Reported collected" /><Stat n={money(t.pipelineEstimateCents)} label="Estimates and proposals, not revenue" /><Stat n={`${t.reports} from ${t.businesses}`} label="Reports from businesses" /></div>
      <div className="grid g2">
        <div className="panel"><h2>Confirmed collected by source</h2>{r.data.bySource.length ? r.data.bySource.map((s: any) => <div key={s.source} className="row"><span>{human(s.source)}</span><span>{money(s.confirmedCollectedCents)} · {s.reports} reports</span></div>) : <p className="muted">No reports yet.</p>}
          <h3 style={{ marginTop: 16 }}>Verification</h3>{r.data.byVerification.map((v: any) => <div key={v.verification} className="row small"><span>{human(v.verification)}</span><span>{v.n}</span></div>)}</div>
        <div className="panel"><h2>Needs review</h2>{r.data.review.length ? r.data.review.map((x: any) => (
          <div key={x.id} className="row" style={{ display: 'block' }}><b>{x.number}</b> <span className="small muted">{x.business} · {human(x.lifecycle)}</span> <Tag>{human(x.verification)}</Tag>
            <Act path="/v1/economic/cases" back={back}><input type="hidden" name="txId" value={x.id} /><input name="reason" required placeholder="Reason for the case" aria-label="Case reason" /><Btn kind="quiet">Open a case</Btn></Act></div>)) : <p className="muted">Nothing disputed or waiting for information.</p>}</div>
      </div>
    </>
  );
}

async function Stats({ back }: { back: string }) {
  const r = await api<{ drafts: any[] }>('/v1/economic/public-stats/drafts');
  if (guard(r)) return <Denied />;
  if (!r.ok) return <ApiNotice error={r} />;
  return (
    <div className="grid g2">
      <div>{r.data.drafts.length ? r.data.drafts.map(d => (
        <div key={d.id} className="panel"><h3>{d.from} to {d.to} {d.approvedAt ? <Tag gold>Published</Tag> : <Tag>Waiting for a second reviewer</Tag>}</h3><div className="small muted">Prepared by {d.preparedBy} · {d.suppressedGroups} groups held back for having fewer than three businesses</div>
          {d.industries.map((i: any) => <div key={i.industry + i.currency} className="row small"><span>{i.industry}</span><span>{money(i.confirmedCollectedCents)} · {i.businesses} businesses</span></div>)}
          {!d.approvedAt && !d.preparedByMe ? <Act path={`/v1/economic/public-stats/${d.id}/approve`} back={back}><Btn>Approve for the public impact page</Btn></Act> : null}</div>)) : <div className="panel"><p className="muted">Nothing prepared yet.</p></div>}</div>
      <Act path="/v1/economic/public-stats" back={back} className="panel"><h2>Prepare public statistics</h2><div className="grid g2"><Field label="From" name="from" type="date" required /><Field label="To" name="to" type="date" required /></div>
        <p className="small muted">Only confirmed commercial activity is counted. Industries with fewer than three businesses are left out. A different reviewer must approve before anything appears on the public site.</p><Btn>Prepare</Btn></Act>
    </div>
  );
}

async function Ledger({ back, month }: { back: string; month: string }) {
  const [b, s] = await Promise.all([api<any>('/v1/governance/ledger/basis'), api<any>(`/v1/governance/ledger/statement?month=${month}`)]);
  if (guard(b)) return <Denied />;
  if (!b.ok) return <ApiNotice error={b} />;
  const basis = b.data.basis;
  const here = `${back}&month=${month}`;
  return (
    <>
      <form className="btns" action="/portal/admin"><input type="hidden" name="tab" value="ledger" /><label className="fld"><span>Statement month</span><input type="month" name="month" defaultValue={month} /></label><Btn kind="line">Show</Btn></form>
      {s.ok ? (<>
        {s.data.note ? <p className="flash ok">{s.data.note}</p> : null}
        <div className="grid g4" style={{ marginBottom: 20 }}><Stat n={money(s.data.gross)} label="Eligible receipts" /><Stat n={money(s.data.refunds + s.data.lost - s.data.restored)} label="Refunds and disputes" /><Stat n={money(s.data.net)} label="Net basis" /><Stat n={money(s.data.fee)} label="Fee due" gold /></div>
        <div className="panel"><h2>Entries for {month}</h2>{s.data.entries.length ? s.data.entries.map((e: any, i: number) => <div key={i} className="row small"><span>{e.d} · {human(e.kind)} · {human(e.category)}{e.processor_ref ? ` · ${e.processor_ref}` : ''}</span><span>{money(e.a)}</span></div>) : <p className="muted">No entries this month.</p>}
          <p className="small muted">Waived under the founding waiver {money(s.data.waived)} · not eligible {money(s.data.excluded)} · carried forward {money(s.data.carry)}</p></div></>) : <ApiNotice error={s} />}
      <div className="grid g2">
        <Act path="/v1/governance/ledger" back={here} className="panel"><h2>Record a ledger entry</h2>
          <div className="grid g3"><Field label="Date" name="entryDate" type="date" required /><Pick label="Type" name="kind" options={[['receipt', 'Receipt'], ['refund', 'Refund'], ['dispute_lost', 'Dispute lost'], ['dispute_won', 'Dispute won']]} required /><Pick label="Category" name="category" options={LEDGER_CATS.map(c => [c, human(c)] as [string, string])} required /></div>
          <div className="grid g3"><Field label="Amount in dollars" name="amountCents:c" type="number" step="0.01" min={0.01} required /><Field label="Original receipt date" name="originalDate" type="date" /><Field label="Processor reference" name="processorRef" /></div>
          <Field label="Note" name="note" /><p className="small muted">Entries can’t be edited or deleted. Record a refund or dispute entry to correct one.</p><Btn>Record</Btn></Act>
        <div className="panel"><h2>Fee terms</h2>{basis ? <div className="kv small"><b>Base rate</b><span>{basis.ratePct} percent</span><b>Tiers</b><span>{basis.tiers.length ? basis.tiers.map((x: any) => `${x.ratePct}% up to ${x.upToCents == null ? 'any amount' : money(x.upToCents)}`).join(', ') : 'None'}</span>
          <b>Eligible</b><span>{basis.eligible.map(human).join(', ')}</span><b>Accepted</b><span>{basis.acceptedAt ? dateParts(basis.acceptedAt).long : 'Not yet, billing on hold'}</span></div> : <p className="muted">No fee terms set.</p>}
          {basis && !basis.acceptedAt ? <Act path="/v1/governance/ledger/basis/accept" back={here}><Btn>Accept these terms as association owner</Btn></Act> : null}
          <Act path="/v1/governance/ledger/basis" method="PUT" back={here}><h3 style={{ marginTop: 16 }}>Set new terms</h3><div className="grid g2"><Field label="Base rate percent" name="ratePct:n" type="number" step="0.01" min={0} max={100} required /><Field label="Eligible categories, separated by commas" name="eligible:a" defaultValue="dues, joining" required /></div>
            <Field label="Tiers as JSON, optional" name="tiers:j" placeholder='[{"upToCents":500000,"ratePct":5},{"upToCents":null,"ratePct":3}]' /><Field label="Reason for the change" name="reason" required /><Btn kind="line">Save terms</Btn></Act></div>
      </div>
    </>
  );
}

async function Agents({ back }: { back: string }) {
  const [r, runs] = await Promise.all([api<{ provider: any; agents: any[] }>('/v1/agents'), api<{ runs: any[] }>('/v1/agents/runs?all=true')]);
  if (!r.ok) return <ApiNotice error={r} />;
  const p = r.data.provider;
  return (
    <>
      <div className="grid g2">
        <Act path="/v1/agents/provider" method="PUT" back={back} className="panel" bools={['enabled']}><h2>AI provider</h2>
          <div className="kv small"><b>Host key</b><span>{p.keyConfigured ? 'Configured on the server' : 'Not configured'}</span><b>Status</b><span>{p.enabled ? 'On' : 'Off'}</span></div>
          <div className="grid g3"><Field label="Model" name="model" defaultValue={p.model} required /><Pick label="Effort" name="effort" options={[['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]} required defaultValue={p.effort} /><Field label="Runs per month" name="monthlyRunLimit:n" type="number" min={0} defaultValue={p.monthlyRunLimit} /></div>
          <Check label="Switch agents on" name="enabled:b" /><p className="small muted">The API key is added to the server settings by the platform owner and is never entered here. Turning agents on starts paid usage, so it needs administrator approval.</p><Btn>Save</Btn></Act>
        <div className="panel"><h2>Agents</h2>{r.data.agents.map(a => (
          <div key={a.key} className="row"><span>{a.name}{a.adminOnly ? ' (administrators)' : ''}</span>
            <Act path={`/v1/agents/${a.key}/enabled`} method="PUT" back={back} bools={a.enabled ? ['enabled'] : []}>{a.enabled ? null : <input type="hidden" name="enabled:b" value="true" />}<Btn kind="quiet">{a.enabled ? 'Switch off' : 'Switch on'}</Btn></Act></div>))}</div>
      </div>
      <div className="panel"><h2>Agent log</h2>{guard(runs) ? <p className="muted">The full log needs the agent log permission.</p> : !runs.ok ? <ApiNotice error={runs} /> : runs.data.runs.length ? runs.data.runs.map(x => <div key={x.id} className="row small"><span>{dateParts(x.createdAt).long} · {x.agent} · {x.title}</span><Tag>{human(x.status)}</Tag></div>) : <p className="muted">No agent activity.</p>}</div>
    </>
  );
}

const OUTCOME: Record<string, string> = { answered: 'Answered', referred_attorney: 'Advice declined, attorney referral offered', transferred_human: 'Asked for a person', agent_unavailable: 'Agent unavailable' };
const FLAG: Record<string, string> = { disclaimer: 'Opening disclaimer', advice_request: 'Legal advice request declined', advice_blocked: 'Drafted answer held back and replaced with the referral', human_requested: 'Asked for a person', unavailable: 'Agent unavailable' };
async function Calls({ back, call }: { back: string; call?: string }) {
  const [s, list, one] = await Promise.all([api<any>('/v1/voice/settings'), api<{ calls: any[] }>('/v1/voice/calls'), call ? api<{ call: any; turns: any[] }>(`/v1/voice/calls/${call}`) : Promise.resolve(null)]);
  if (guard(s) || guard(list)) return <Denied />;
  if (!s.ok) return <ApiNotice error={s} />;
  if (!list.ok) return <ApiNotice error={list} />;
  const here = call ? `${back}&call=${call}` : back;
  return (
    <>
      <p className="small muted">The Legal Information Voice Agent takes calls and answers questions about THE NET and general legal information. It never gives legal advice. When a caller asks for advice it says so and offers a licensed attorney referral or a person at THE NET. {s.data.note}</p>
      <div className="grid g2">
        <Act path="/v1/voice/settings" method="PUT" back={back} className="panel" bools={['enabled']}><h2>Phone answering</h2>
          <div className="kv small"><b>Mode</b><span>{s.data.voiceMode === 'test' ? 'Test mode' : 'Off'}</span><b>Phone provider on the server</b><span>{s.data.providerConfigured ? 'Configured in test mode' : 'Not configured'}</span><b>Status</b><span>{s.data.enabled ? 'On' : 'Off'}</span></div>
          <Pick label="Phone provider" name="provider" options={[['none', 'None'], ['twilio', 'Twilio (test mode)']]} defaultValue={s.data.provider} />
          <Field label="Opening message" name="greeting" type="textarea" rows={4} defaultValue={s.data.greeting} />
          <Field label="What the agent says when asked for legal advice" name="referralText" type="textarea" rows={3} defaultValue={s.data.referralText} />
          <Field label="How callers reach a person at THE NET" name="humanContact" defaultValue={s.data.humanContact ?? ''} />
          <Check label="Answer phone calls" name="enabled:b" checked={s.data.enabled} />
          <p className="small muted">The phone provider and its keys are set up in the server settings by the platform owner and are never entered here. Nothing is bought or switched on from this page.</p><Btn>Save</Btn></Act>
        <div className="panel"><h2>Test call</h2>
          {one?.ok ? <>
            <div className="small muted">{one.data.call.caller ?? 'Caller'} · started {dateParts(one.data.call.startedAt).long} · {one.data.call.status === 'open' ? 'In progress' : OUTCOME[one.data.call.outcome] ?? human(one.data.call.outcome)}</div>
            {one.data.turns.map(x => <div key={x.n} className="row small"><span><b>{x.speaker === 'agent' ? 'Agent' : 'Caller'}</b> {x.text}</span>{x.flag ? <Tag gold={x.flag === 'advice_request' || x.flag === 'advice_blocked'}>{FLAG[x.flag] ?? human(x.flag)}</Tag> : null}</div>)}
            {one.data.call.status === 'open' && one.data.call.channel === 'test' ? <>
              <Act path={`/v1/voice/calls/${call}/turns`} back={here}><Field label="Say as the caller" name="text" required /><Btn>Send</Btn></Act>
              <Act path={`/v1/voice/calls/${call}/end`} back={here}><Btn kind="quiet">End call</Btn></Act></> : null}
          </> : <><p className="small">Start a call from here to hear how the agent answers. Typed lines stand in for speech and nothing reaches a phone network.</p>
            <Act path="/v1/voice/test-calls" back={back} next={`${back}&call={id}`}><Field label="Caller label" name="caller" /><Btn>Start test call</Btn></Act></>}
        </div>
      </div>
      <div className="panel"><h2>Call log</h2>{list.data.calls.length ? list.data.calls.map(c => (
        <div key={c.id} className="row small"><span>{dateParts(c.startedAt).long} · {c.channel === 'test' ? 'Test call' : 'Phone'} · {c.caller ?? 'Unknown caller'} · {c.turns} lines{c.adviceDeclined ? ` · ${c.adviceDeclined} advice ${c.adviceDeclined === 1 ? 'request' : 'requests'} declined` : ''}</span>
          <span><Tag>{c.status === 'open' ? 'In progress' : OUTCOME[c.outcome] ?? human(c.outcome)}</Tag> <a href={`${back}&call=${c.id}`}>Transcript</a></span></div>)) : <p className="muted">No calls yet.</p>}</div>
    </>
  );
}

const SOCIAL_CH: [string, string][] = [['facebook', 'Facebook'], ['instagram', 'Instagram'], ['linkedin', 'LinkedIn'], ['x', 'X'], ['tiktok', 'TikTok'], ['youtube', 'YouTube'], ['threads', 'Threads']];
const SP_STATUS: Record<string, string> = { draft: 'Draft', pending_approval: 'Pending approval', scheduled: 'Scheduled', published: 'Published', expired: 'Expired', archived: 'Archived', withdrawn: 'Withdrawn' };
async function Spotlight({ back, business, crmBiz, crmContact }: { back: string; business?: string; crmBiz?: string; crmContact?: string }) {
  const sel = business && /^[0-9a-f-]{36}$/.test(business) ? business : undefined;
  const uid = /^[0-9a-f-]{36}$/;
  const crm = sel && crmBiz && crmContact && uid.test(crmBiz) && uid.test(crmContact) ? { biz: crmBiz, contact: crmContact } : null;
  const interviews = await api<{interviews:any[]}>('/v1/spotlight/interviews?status=approved');
  const open = await api<{ interviews: any[] }>('/v1/spotlight/interviews');
  const waiting = open.ok ? open.data.interviews.filter((i: any) => ['requested', 'scheduled', 'recorded'].includes(i.status)) : [];
  const approved: [string,string][] = interviews.ok ? interviews.data.interviews.filter((i: any) => !sel || i.business.id === sel).map((i):[string,string]=>[i.id, i.business.name+' · '+String(i.preferredMonth).slice(0,7)]) : [];
  const [apps, tiers, biz, sched, lst] = await Promise.all([api<{ applications: any[] }>('/v1/spotlight/sponsors/applications'), api<{ tiers: any[] }>('/v1/spotlight/sponsors/tiers'), directory(null),
    api<{ features: any[]; canPublish: boolean }>('/v1/spotlight/features/admin'), sel ? api<{ listings: any[] }>(`/v1/spotlight/features/listings/${sel}`) : Promise.resolve(null)]);
  const horizon = (() => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 24); return d.toISOString().slice(0, 7); })();
  const here = sel ? `${back}&business=${sel}` : back;
  const IV: Record<string, string> = { requested: 'Requested', scheduled: 'Scheduled', recorded: 'Recorded, waiting for the owner\'s consent' };
  return (
    <>
      <div className="panel" data-testid="interview-requests"><h2>Interview requests</h2>
        <p className="small muted">Schedule each interview, mark it recorded once it is done, or decline it. The owner gives consent after it is recorded, and only then can a Spotlight be made from it.</p>
        {!open.ok ? <ApiNotice error={open} /> : waiting.length ? waiting.map((i: any) => (
          <div key={i.id} className="row" data-testid="interview-request" style={{ alignItems: 'flex-start' }}><div style={{ flex: 1 }}><b>{i.business.name}</b> · {String(i.preferredMonth).slice(0, 7)} <Tag gold={i.status === 'recorded'}>{IV[i.status]}</Tag>
            <div className="small muted">{i.scheduledAt ? `${new Date(i.scheduledAt).toLocaleString('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short' })} Central${i.location ? ` · ${i.location}` : ''}` : 'Not scheduled yet'}</div><p className="small">{i.topics}</p></div>
            <div>{['requested', 'scheduled'].includes(i.status) ? <Act path={`/v1/spotlight/interviews/${i.id}`} back={here} ok="interviewScheduled"><input type="hidden" name="action" value="schedule" />
                <Field label="Date and time (Central)" name="scheduledAt:dt" type="datetime-local" required /><Field label="Place or call link" name="location" /><Btn kind="line">{i.status === 'scheduled' ? 'Change time' : 'Schedule'}</Btn></Act> : null}
              <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>{i.status === 'scheduled' ? <Act path={`/v1/spotlight/interviews/${i.id}`} back={here} ok="interviewRecorded" inline><input type="hidden" name="action" value="recorded" /><Btn>Mark recorded</Btn></Act> : null}
                {['requested', 'scheduled'].includes(i.status) ? <Act path={`/v1/spotlight/interviews/${i.id}`} back={here} ok="interviewDeclined" inline><input type="hidden" name="action" value="decline" /><Btn kind="quiet">Decline</Btn></Act> : null}</div></div></div>
        )) : <p className="muted small">No interview requests waiting.</p>}
      </div>
      <div className="grid g2">
        {!sel ? <div className="panel"><h2 data-testid="spotlight-panel">Make Spotlight of the Month</h2>
          <p className="small muted">Schedule up to 24 months ahead. A spotlight publishes on the website and in the app at its publication time once it is approved, and the one before it moves to Spotlight History with its content kept.</p>
          <form method="get" action="/portal/admin"><input type="hidden" name="tab" value="spotlight" /><Pick label="Featured member" name="business" options={biz} required /><button className="btn btn-line">Choose this member</button></form></div>
        : <Act path="/v1/spotlight/features" back={here} className="panel" bools={['showWeb', 'showApp', 'submit']}><h2 data-testid="spotlight-panel">Make Spotlight of the Month</h2>
          <p className="small muted">Schedule up to 24 months ahead. A spotlight publishes on the website and in the app at its publication time once it is approved, and the one before it moves to Spotlight History with its content kept.</p>
          <><input type="hidden" name="businessId" value={sel} />
            {crm ? <><input type="hidden" name="crmBusinessId" value={crm.biz} /><input type="hidden" name="crmContactId" value={crm.contact} /><p className="small" data-testid="spotlight-from-crm">Started from a CRM contact. The office keeps where it came from; it is never shown publicly.</p></> : null}
            <p className="small">Featured member: <b>{biz.find(x => x[0] === sel)?.[1] ?? 'Selected member'}</b> · <a href={`${back}`}>Choose another</a></p>
            {approved.length ? null : <p className="small" data-testid="no-approved-interview">This member has no approved interview yet. Schedule and record the interview above, and the owner gives consent, before you make the Spotlight.</p>}
            <div className="grid g2"><Field label="Spotlight month" name="month" type="month" required min={new Date().toISOString().slice(0, 7)} max={horizon} /><Pick label="Approved interview" name="interviewId" options={approved} required /></div>
            <Field label="Spotlight title" name="headline" required /><Field label="Business story" name="story" type="textarea" rows={5} required />
            <div className="grid g2"><Field label="Cover photograph link" name="coverUrl" type="url" placeholder="https://" /><Field label="Introduction video link" name="videoUrl" type="url" placeholder="https://" /></div>
            <fieldset className="fld"><span>Featured products and services</span>{lst && lst.ok && lst.data.listings.length ? lst.data.listings.map((l: any) => (
              <label key={l.id} className="small chk"><input type="checkbox" name="listingIds:a" value={l.id} /> {l.name} <span className="muted">({['service', 'consultation'].includes(l.kind) ? 'service' : 'product'})</span></label>))
              : <p className="small muted">This member has no published listings yet.</p>}</fieldset>
            <div className="grid g2"><Field label="Publication date and time (Central)" name="publishAt:dt" type="datetime-local" /><Field label="Expiration date and time (Central)" name="expiresAt:dt" type="datetime-local" /></div>
            <p className="small muted">Left blank, it publishes at the start of the month and expires at the start of the next.</p>
            <div className="row"><Check label="Show on the website" name="showWeb:b" checked /><Check label="Show in the mobile app" name="showApp:b" checked /></div>
            <fieldset className="fld"><span>Social media distribution</span>{SOCIAL_CH.map(([k, v]) => <label key={k} className="small chk"><input type="checkbox" name="socialChannels:a" value={k} /> {v}</label>)}</fieldset>
            <Field label="Message for social posts" name="socialMessage" />
            <p className="small muted">Social posts are not sent automatically. These settings record where the office will share the spotlight.</p>
            {sched.ok && sched.data.canPublish ? <Check label="Allow more than one featured member this month" name="allowMultiple:b" /> : null}
            <Check label="Send for approval now" name="submit:b" />
            <Btn>Save spotlight</Btn></>
        </Act>}
        <div className="panel" data-testid="spotlight-schedule"><h2>Spotlight schedule</h2>
          {!sched.ok ? <ApiNotice error={sched} /> : sched.data.features.length ? sched.data.features.map((f: any) => (
            <div key={f.id} className="row small" data-testid="spotlight-row" style={{ display: 'block', padding: '8px 0' }}>
              <div><b>{String(f.month).slice(0, 7)}</b> · {f.business.name} · {f.headline} <Tag gold={f.status === 'published' || f.status === 'scheduled'}>{SP_STATUS[f.status] ?? f.status}</Tag> {f.crmSource ? <span className="small" data-testid="spotlight-crm-source">From the CRM of {f.crmSource.businessName}. </span> : null}{f.results ? <span className="small" data-testid="spotlight-admin-results">{plural(f.results.views, 'visit')}, {plural(f.results.questions, 'question')}, {plural(f.results.wonDeals, 'deal')} won. </span> : null}{['draft', 'pending_approval'].includes(f.status) ? <span className="small" data-testid="spotlight-wording">{f.wordingApproved ? 'The owner approved this wording.' : 'Waiting for the owner to approve this wording.'}</span> : null}</div>
              <div className="muted">Publishes {f.publishAt ? new Date(f.publishAt).toLocaleString('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short' }) : 'not set'} · expires {f.expiresAt ? new Date(f.expiresAt).toLocaleString('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short' }) : 'not set'} · {[f.showWeb && 'website', f.showApp && 'app'].filter(Boolean).join(' and ') || 'hidden'}{f.socialChannels.length ? ` · share on ${f.socialChannels.join(', ')}` : ''}</div>
              <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                {f.status === 'draft' ? <Act path={`/v1/spotlight/features/${f.id}/status`} back={here} inline><input type="hidden" name="action" value="submit" /><Btn kind="line">Send for approval</Btn></Act> : null}
                {['draft', 'pending_approval'].includes(f.status) && sched.data.canPublish ? <Act path={`/v1/spotlight/features/${f.id}/status`} back={here} inline><input type="hidden" name="action" value="approve" /><Btn>Approve and schedule</Btn></Act> : null}
                {['pending_approval', 'scheduled'].includes(f.status) ? <Act path={`/v1/spotlight/features/${f.id}/status`} back={here} inline><input type="hidden" name="action" value="return" /><Btn kind="quiet">Return to draft</Btn></Act> : null}
                {['draft', 'pending_approval', 'scheduled', 'published'].includes(f.status) ? <Act path={`/v1/spotlight/features/${f.id}/status`} back={here} inline><input type="hidden" name="action" value="withdraw" /><Btn kind="quiet">Withdraw</Btn></Act> : null}
              </div>
            </div>)) : <p className="muted">No spotlights scheduled yet.</p>}
          <p className="small"><a href="/spotlight">Spotlight History on the website</a></p>
          <h3 style={{ marginTop: 16 }}>Monthly pairings</h3><Act path="/v1/spotlight/pairings/generate" back={here}><Field label="Month" name="month" type="month" required /><Btn kind="line">Generate pairings</Btn></Act>
        </div>
      </div>
      <div className="grid g2">
        <div className="panel"><h2>Sponsor applications</h2>{guard(apps) ? <p className="muted">Needs the sponsor manager role.</p> : !apps.ok ? <ApiNotice error={apps} /> : apps.data.applications.length ? apps.data.applications.map(a => (
          <div key={a.id} className="row" style={{ display: 'block' }}><b>{a.business}</b> <Tag gold>{a.tier}</Tag> <Tag>{human(a.status)}</Tag>{a.message ? <p className="small">{a.message}</p> : null}
            <div><a href={`/portal/sponsors?view=office&app=${a.id}`}>Open in the sponsor office: agreement, signature, approval and 501(c)(3) documents</a></div></div>))
          : <p className="muted">No sponsor applications.</p>}</div>
        <Act path="/v1/spotlight/sponsors/tiers" back={back} className="panel"><h2>Sponsor tiers</h2>{tiers.ok ? tiers.data.tiers.map((t: any) => <div key={t.id} className="row small"><span>{t.name}</span><span>{t.priceCents != null ? `${money(t.priceCents)} per ${t.interval}` : 'Price on request'}</span></div>) : null}
          <div className="grid g3" style={{ marginTop: 12 }}><Field label="Key" name="key" placeholder="gold" required /><Field label="Name" name="name" required /><Field label="Rank" name="rank:n" type="number" /></div>
          <div className="grid g2"><Field label="Price in dollars" name="priceCents:c" type="number" step="0.01" min={0} /><Pick label="Billed per" name="interval" options={['month', 'quarter', 'year', 'event']} /></div>
          <Field label="Benefits, separated by commas" name="benefits:a" />
          <div className="grid g3"><Pick label="Kind" name="kind" options={[['annual', 'Annual package'], ['program', 'Program underwriting'], ['event', 'Single event']]} required defaultValue="annual" /><Field label="Who it fits" name="fits" /><Field label="Most active sponsors at once" name="activeLimit:n" type="number" min={1} /></div>
          <div className="grid g3"><Field label="Introductions a quarter" name="introsPerQuarter:n" type="number" min={0} /><Field label="Speaking or panel seats a year" name="speakingSeats:n" type="number" min={0} /><Field label="Spotlight interviews a year" name="spotlightInterviews:n" type="number" min={0} /></div>
          <Field label="Where it shows, separated by commas" name="placements:a" placeholder="Home page, Newsletter, Events" /><Field label="What the sponsor receives, separated by commas (fills each new agreement)" name="deliverablesTemplate:a" />
          <Check label="One sponsor per business category" name="categoryExclusive:b" />
          <p className="small muted">No payment is taken. Sponsor billing stays off until merchant terms are approved.</p><Btn kind="line">Add tier</Btn></Act>
      </div>
    </>
  );
}

async function Industries({ sp }: { sp: { period?: string; from?: string; to?: string } }) {
  const PER: [string, string][] = [['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['quarter', 'This quarter'], ['year', 'This year'], ['lifetime', 'Lifetime']];
  const period = [...PER.map(p => p[0]), 'custom'].includes(sp.period ?? '') ? sp.period! : 'month';
  const qs = new URLSearchParams({ period, ...(period === 'custom' ? { from: sp.from ?? '', to: sp.to ?? '' } : {}) }).toString();
  const r = await api<any>(`/v1/industry-intelligence?${qs}`);
  if (guard(r)) return <Denied />;
  if (!r.ok) return <ApiNotice error={r} />;
  const d = r.data; const T = d.totals;
  const pct = (v: number | null) => v == null ? 'Not available' : `${v}%`;
  const shown = d.industries.filter((i: any) => i.active || i.revenueReports || i.referralsIn || i.referralsOut || i.eventRegistrations || i.govAwards || i.grantAwards || i.pipelineOpen || i.ended);
  return (
    <section data-testid="industry-intelligence">
      <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>{PER.map(([k, l]) => <a key={k} className={k === period ? 'btn' : 'btn quiet'} style={k === period ? { background: 'var(--gold-500)', color: '#fff' } : undefined} href={`/portal/admin?tab=industries&period=${k}`}>{l}</a>)}</div>
      <form method="get" action="/portal/admin" className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 12 }}>
        <input type="hidden" name="tab" value="industries" /><input type="hidden" name="period" value="custom" />
        <label className="small">Start date <input type="date" name="from" required defaultValue={period === 'custom' ? d.period.from : ''} /></label>
        <label className="small">End date <input type="date" name="to" required defaultValue={period === 'custom' ? d.period.to : ''} /></label>
        <button className="btn quiet" type="submit">Show custom date range</button>
      </form>
      <p className="small"><b data-testid="industry-period">{d.period.label}</b> · {d.period.from} to {d.period.to} · <a href={`/api/industry-intelligence?${qs}`} data-testid="industry-csv">Download the industry table as CSV</a></p>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Stat n={T.active} label={`Active member businesses${T.unassignedActive ? `, ${T.unassignedActive} with no industry given` : ''}`} gold />
        <Stat n={money(T.revenueCents)} label={`Revenue members reported, ${T.revenueReports} reports`} />
        <Stat n={T.referrals} label="Referrals between member businesses" gold />
        <Stat n={`${T.govAwards} · ${T.grantAwards}`} label={`Government contract and grant awards, ${money(T.govAwardCents + T.grantAwardCents)}`} />
      </div>
      <div className="panel" style={{ marginBottom: 16, overflowX: 'auto' }}><h2>By industry</h2>
        {shown.length ? <table className="table small" data-testid="industry-table"><thead><tr><th>Industry</th><th>Active</th><th>Joined</th><th>Growth</th><th>Retention</th><th>Revenue reported</th><th>Average transaction</th><th>Referrals sent</th><th>Referrals received</th><th>Open opportunities</th><th>Event registrations</th><th>Government awards</th><th>Grant awards</th></tr></thead>
          <tbody>{shown.map((i: any) => <tr key={i.id} data-testid="industry-row"><td><b>{i.name}</b></td><td>{i.active}</td><td>{i.joined}</td><td>{pct(i.growthRate)}</td><td>{pct(i.retentionRate)}</td><td>{money(i.revenueCents)}</td>
            <td>{i.averageTransactionCents == null ? 'Not available' : money(i.averageTransactionCents)}</td><td>{i.referralsOut}</td><td>{i.referralsIn}</td><td>{i.pipelineOpen} · {money(i.pipelineCents)}</td><td>{i.eventRegistrations}</td>
            <td>{i.govAwards}{i.govAwards ? ` · ${money(i.govAwardCents)}` : ''}</td><td>{i.grantAwards}{i.grantAwards ? ` · ${money(i.grantAwardCents)}` : ''}</td></tr>)}</tbody></table> : <p className="muted">No member activity recorded for this period.</p>}
        <p className="small muted">Not tracked: {d.notTracked.join(', ')}. Industries with no members or activity are listed under underrepresented industries.</p>
      </div>
      <div className="grid g2" style={{ marginBottom: 16 }}>
        <div className="panel" data-testid="industry-collaboration"><h2>Strong collaboration between industries</h2>
          {d.collaboration.length ? d.collaboration.map((p: any) => <div key={p.a + p.b} className="row small"><span><b>{p.a}</b> and <b>{p.b}</b></span><span>{p.referrals} referrals · {p.revenueReports} revenue reports · {money(p.revenueCents)}</span></div>) : <p className="muted">No referrals or revenue reports between different industries in this period.</p>}
          <h3 style={{ marginTop: 14 }}>Referrals between industries</h3>
          {d.referralPairs.length ? d.referralPairs.slice(0, 20).map((p: any) => <div key={p.from + p.to} className="row small"><span>{p.from} to {p.to}</span><b>{p.referrals}</b></div>) : <p className="muted">No referrals in this period.</p>}</div>
        <div className="panel" data-testid="industry-recommendations"><h2>Growth recommendations</h2>
          {d.recommendations.length ? d.recommendations.map((x: any) => <div key={x.text} className="small" style={{ marginBottom: 8 }}><b>{x.text}</b> <Tag>{x.kind === 'geographic' ? 'Geographic' : 'Industry'}</Tag><div className="muted">{x.evidence}</div></div>) : <p className="muted">No recommendations from this period's records.</p>}
          <h3 style={{ marginTop: 14 }}>Underrepresented industries</h3>
          <p className="small">{d.underrepresented.slice(0, 40).map((u: any) => `${u.name} (${u.active})`).join(', ') || 'None'}</p>
          <h3 style={{ marginTop: 14 }}>Active members by city</h3>
          {d.cities.slice(0, 12).map((c: any) => <div key={c.city + c.region} className="row small"><span>{c.city}{c.region ? `, ${c.region}` : ''}</span><b>{c.active}</b></div>)}
          <p className="small" style={{ marginTop: 10 }}>Monthly industry reports go to the industry leaders you name in <a href="/portal/monthly-reports">Monthly Reports</a>.</p></div>
      </div>
      <p className="small muted">{d.method}</p>
    </section>);
}

async function NetworkRevenue({ sp }: { sp: Record<string, string | undefined> }) {
  const KEYS = ['period', 'from', 'to', 'city', 'state', 'country', 'chapter', 'category', 'industry', 'verification', 'tenure'];
  const q = new URLSearchParams(); for (const k of KEYS) { const v = sp[k]; if (v) q.set(k, v); }
  if (!q.get('period')) q.set('period', 'year');
  if (q.get('period') !== 'custom') { q.delete('from'); q.delete('to'); }
  const r = await api<any>(`/v1/network-revenue?${q}`);
  if (guard(r)) return <Denied />;
  if (!r.ok) return <ApiNotice error={r} />;
  const d = r.data; const S = d.summary; const o = d.options; const f = d.filters;
  const pct = (v: number | null) => v == null ? 'Not available' : `${v}%`;
  const sel = (name: string, label: string, opts: [string, string][]) => (
    <label className="small">{label} <select name={name} defaultValue={f[name] ?? ''}><option value="">All</option>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>);
  return (
    <section data-testid="network-revenue">
      <form method="get" action="/portal/admin" className="panel" style={{ marginBottom: 16 }} data-testid="network-filters">
        <input type="hidden" name="tab" value="network" />
        <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          {sel('period', 'Period', [['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['quarter', 'This quarter'], ['year', 'This year'], ['lifetime', 'Lifetime'], ['custom', 'Custom date range']])}
          <label className="small">Start date <input type="date" name="from" defaultValue={d.period.period === 'custom' ? d.period.from : ''} /></label>
          <label className="small">End date <input type="date" name="to" defaultValue={d.period.period === 'custom' ? d.period.to : ''} /></label>
          <label className="small">City <input name="city" defaultValue={f.city ?? ''} /></label>
          <label className="small">State <input name="state" defaultValue={f.state ?? ''} /></label>
          <label className="small">Country <input name="country" maxLength={2} size={3} defaultValue={f.country ?? ''} /></label>
          {sel('chapter', 'Chapter', o.chapters.map((c: any) => [c.id, c.name]))}
          {sel('category', 'Business category', o.categories.map((c: any) => [String(c.id), c.name]))}
          {sel('industry', 'Industry', o.industries.map((c: any) => [String(c.id), c.name]))}
          {sel('verification', 'Verification', o.verification.map((v: string) => [v, human(v)]))}
          {sel('tenure', 'Member tenure', o.tenure.map((x: any) => [x.key, x.label]))}
          <button className="btn quiet" type="submit">Apply filters</button>
        </div>
      </form>
      <p className="small"><b data-testid="network-period">{d.period.label}</b> · {d.period.from} to {d.period.to} · <a href={`/api/network-revenue?${q}`} data-testid="network-csv">Download the businesses as CSV</a></p>
      <div className="grid g4" style={{ marginBottom: 16 }} data-testid="network-summary">
        <Stat n={money(S.revenueCents)} label={`Revenue members reported, ${S.reports} member-to-member transactions from ${S.reportingBusinesses} businesses`} gold />
        <Stat n={S.averageTransactionCents == null ? 'Not available' : money(S.averageTransactionCents)} label="Average transaction value" />
        <Stat n={S.averagePerActiveMemberCents == null ? 'Not available' : money(S.averagePerActiveMemberCents)} label={`Average business per active member, ${S.active} active`} gold />
        <Stat n={`${S.recurringPairs}`} label={`Recurring business relationships, ${money(S.recurringCents)}`} />
        <Stat n={pct(S.retentionRate)} label={`Member retention, ${S.atStart} in membership at the start`} />
        <Stat n={pct(S.cancellationRate)} label={`Cancellation rate, ${S.ended} ended (${S.canceledInPeriod} cancellations in the period)`} />
      </div>
      <div className="grid g2" style={{ marginBottom: 16 }}>
        <div className="panel" data-testid="network-geo"><h2>Geographic participation</h2>
          {d.byState.map((x: any) => <div key={x.state} className="row small"><span>{x.state}</span><span>{x.active} active · {money(x.revenueCents)}</span></div>)}
          <h3 style={{ marginTop: 12 }}>Cities</h3>
          {d.byCity.slice(0, 15).map((x: any) => <div key={x.city + x.state} className="row small"><span>{x.city}{x.state ? `, ${x.state}` : ''}</span><span>{x.active} active</span></div>)}</div>
        <div className="panel"><h2>Industry participation by category</h2>
          {d.byCategory.map((x: any) => <div key={x.category} className="row small"><span>{x.category}</span><span>{x.active} active · {money(x.revenueCents)}</span></div>)}</div>
      </div>
      <div className="panel" style={{ marginBottom: 16, overflowX: 'auto' }}><h2>Businesses behind these figures</h2>
        {d.businesses.length ? <table className="table small" data-testid="network-businesses"><thead><tr><th>Business</th><th>City</th><th>Industry</th><th>Reports</th><th>Revenue reported</th></tr></thead>
          <tbody>{d.businesses.map((b: any) => <tr key={b.id} data-testid="network-business"><td>{b.name}</td><td>{[b.city, b.state].filter(Boolean).join(', ')}</td><td>{b.industry ?? ''}</td><td>{b.reports}</td><td>{money(b.revenueCents)}</td></tr>)}</tbody></table>
          : <p className="muted">No revenue reported by businesses matching these filters in this period.</p>}
        <p className="small muted">Totals per business only, for administrators who can read finance. Report notes stay with the business.</p></div>
      <p className="small muted">{d.notAvailable.join('. ')}.</p>
      <p className="small muted">{d.method}</p>
    </section>);
}

async function Deletions({ back, status }: { back: string; status: string }) {
  const r = await api<{ requests: any[] }>(`/v1/admin/deletion-requests?status=${status}`);
  return (
    <div className="panel" data-testid="deletion-queue"><h2>Account deletion requests</h2>
      <p className="small muted">Members ask from Settings on the website or in the app. Completing removes the person's sign-in, name, email address, photo, followers and devices, ends every session and takes them off their businesses. Business records stay with the business. Where the person is the only owner of a business, arrange who keeps it first.</p>
      <nav className="chips">{['requested', 'completed', 'cancelled'].map(s => <a key={s} className="chip" aria-current={s === status ? 'true' : undefined} href={`${back}&status=${s}`}>{human(s)}</a>)}</nav>
      {!r.ok ? <ApiNotice error={r} /> : r.data.requests.length ? r.data.requests.map(q => (
        <div key={q.id} className="row" data-testid="deletion-row" style={{ alignItems: 'flex-start' }}>
          <div><b>{q.user.name ?? 'Member'}</b> <span className="small muted">{q.user.email ?? ''}</span>
            <div className="small muted">Asked {String(q.requestedAt).slice(0, 10)} from the {q.client === 'mobile' ? 'mobile app' : 'website'}{q.reason ? ` · ${q.reason}` : ''}{q.completedAt ? ` · completed ${String(q.completedAt).slice(0, 10)}` : ''}{q.officeNote ? ` · ${q.officeNote}` : ''}</div>
            {q.soleOwnerOf.length ? <div className="small">Only owner of {q.soleOwnerOf.map((b: any) => b.name).join(', ')}</div> : null}</div>
          {q.status === 'requested' ? <Act path={`/v1/admin/deletion-requests/${q.id}/complete`} back={back} bools={['confirm']}>
            <Field label="Office note, optional" name="note" />
            <label className="small chk"><input type="checkbox" name="confirm:b" required /> Remove this person's sign-in and personal details</label>
            <Btn>Complete deletion</Btn></Act> : <Tag>{human(q.status)}</Tag>}
        </div>)) : <p className="muted">No {human(status).toLowerCase()} requests.</p>}
    </div>);
}

const PRIVACY_KINDS: Record<string, string> = { export: 'Copy of account data', correct: 'Correction', opt_out_sale_share: 'Do not sell or share', delete: 'Deletion (older request)', access: 'Access (older request)' };
// RR-231 (C21-0362, V30I-0728): how long short-lived records are kept, with a dry run before anything is removed.
const RET_LABEL: Record<string, [string, string]> = {
  read_notifications: ['Read notifications', 'Notices a person has already read.'],
  finished_messages: ['Sent message copies', 'Copies of emails and texts that were sent, failed or were stopped. Automation messages are always kept.'],
  page_visits: ['Page visit counts', 'Daily visit counts for member pages, products, events, sponsor pages and Spotlight stories.'],
  ad_counts: ['Sponsored placement counts', 'Daily times-shown and click counts for sponsored placements.'],
};
async function Retention({ back, sp }: { back: string; sp: Record<string, string | undefined> }) {
  const keys = Object.keys(RET_LABEL);
  const proposed = keys.filter(k => sp[`try_${k}`]).map(k => `${k}=${encodeURIComponent(String(sp[`try_${k}`]))}`).join('&');
  const r = await api<{ categories: any[]; alwaysKept: string[]; proposed: Record<string, number> }>(`/v1/admin/retention${proposed ? `?${proposed}` : ''}`);
  if (guard(r)) return <Denied />;
  if (!r.ok) return <ApiNotice error={r} />;
  const d = r.data;
  return (<>
    <div className="panel" data-testid="retention"><h2>Data retention</h2>
      <p className="small muted">Choose how long each kind of short-lived record is kept. Blank keeps it forever, which is how every kind starts. Try a period first to see how many records it would remove; nothing is removed until you press Remove now or the nightly job runs for a kind that has a period.</p>
      <form method="get" action="/portal/admin" className="row" style={{ gap: 8, flexWrap: 'wrap', borderBottom: 0 }} data-testid="retention-try"><input type="hidden" name="tab" value="retention" />
        {d.categories.map(c => <label key={c.category} className="small">{RET_LABEL[c.category]?.[0]} (days, at least {c.minDays})<input name={`try_${c.category}`} type="number" min={c.minDays} max={3650} defaultValue={d.proposed?.[c.category] ?? c.keepDays ?? ''} /></label>)}
        <button className="btn btn-line">Show what would be removed</button></form>
      {d.categories.map(c => (
        <div key={c.category} className="row" data-testid="retention-row" data-category={c.category} style={{ alignItems: 'flex-start' }}><div style={{ flex: 1 }}>
          <b>{RET_LABEL[c.category]?.[0] ?? c.category}</b><div className="small muted">{RET_LABEL[c.category]?.[1]}</div>
          <div className="small">{c.keepDays ? `Kept ${c.keepDays} days.` : 'Kept forever.'} {d.proposed?.[c.category] || c.keepDays ? `${plural(c.wouldRemove, 'record')} older than ${d.proposed?.[c.category] ?? c.keepDays} days ${d.proposed?.[c.category] ? 'would be' : 'can be'} removed now.` : ''}{c.reason ? ` Reason: ${c.reason}` : ''}</div></div>
          <div style={{ minWidth: 320 }}>
            <Act path={`/v1/admin/retention/${c.category}`} method="PUT" back={back} ok="retentionSaved"><div className="row" style={{ gap: 6, borderBottom: 0 }}>
              <input name="keepDays:n" type="number" min={c.minDays} max={3650} defaultValue={c.keepDays ?? ''} aria-label={`Days to keep ${RET_LABEL[c.category]?.[0]}`} placeholder="Forever" />
              <input name="reason" required minLength={10} aria-label={`Reason for ${RET_LABEL[c.category]?.[0]}`} placeholder="Reason (kept in the audit log)" /><Btn kind="line">Save</Btn></div></Act>
            {c.keepDays ? <Act path={`/v1/admin/retention/${c.category}/apply`} back={back} ok="retentionApplied"><div className="row" style={{ gap: 6, borderBottom: 0 }}>
              <input name="reason" required minLength={10} aria-label={`Reason to remove old ${RET_LABEL[c.category]?.[0]}`} placeholder="Reason (kept in the audit log)" /><Btn kind="quiet">Remove now</Btn></div></Act> : null}
          </div></div>))}
    </div>
    <div className="panel" data-testid="retention-kept"><h2>Always kept</h2><p className="small muted">These are never removed by a retention setting.</p>
      <ul className="small">{d.alwaysKept.map(x => <li key={x}>{x}</li>)}</ul></div>
  </>);
}

async function PrivacyReview({ back }: { back: string }) {
  const r = await api<{ requests: any[] }>('/v1/privacy/review');
  if (guard(r)) return <Denied />;
  if (!r.ok) return <ApiNotice error={r} />;
  return (
    <div className="panel" data-testid="privacy-queue"><h2>Privacy requests</h2>
      <p className="small muted">Members file these from Settings, Account. A request can be worked once the member confirms it with their password, and you cannot handle your own. Completing a copy request prepares an encrypted copy the member downloads for 72 hours. Completing a correction changes the member's name or headline as asked. Deletion requests use the Account deletion tab.</p>
      {r.data.requests.length ? r.data.requests.map(q => {
        const c = q.correction ? [q.correction.displayName ? `name "${q.correction.displayName}"` : '', q.correction.headline !== undefined ? `headline "${q.correction.headline}"` : ''].filter(Boolean).join(' and ') : '';
        const open = !['completed', 'denied'].includes(q.status);
        return (
          <div key={q.id} className="row" data-testid="privacy-review-row" style={{ alignItems: 'flex-start' }}>
            <div><b>{q.member.name}</b> <span className="small muted">{q.member.email}</span> <Tag>{PRIVACY_KINDS[q.kind] ?? human(q.kind)}</Tag>
              <div className="small muted">Filed {String(q.createdAt).slice(0, 10)} · due {String(q.dueAt).slice(0, 10)} · {q.verifiedAt ? 'confirmed by the member' : 'waiting for the member to confirm'}</div>
              {c ? <div className="small">Correct {c}</div> : null}
              {q.detail ? <div className="small">{q.detail}</div> : null}
              {q.resolution ? <div className="small muted">{q.resolution}</div> : null}
              {open ? <Act path={`/v1/privacy/review/${q.id}`} method="PATCH" back={back}>
                <div className="grid g3"><Pick label="Set status" name="status" required options={q.status === 'in_progress' ? [['completed', 'Completed'], ['denied', 'Declined']] : [['in_progress', 'In progress'], ['denied', 'Declined']]} />
                  <Field label="Note to the member" name="resolution" required /><div style={{ alignSelf: 'end' }}><Btn kind="line">Save</Btn></div></div></Act> : null}
            </div>
            <Tag gold={q.status === 'completed'}>{human(q.status)}</Tag>
          </div>);
      }) : <p className="muted">No privacy requests.</p>}
    </div>);
}

async function Controls({ back }: { back: string }) {
  const [c, v] = await Promise.all([api<{ controls: any[] }>('/v1/admin/controls'), api<{ intact: boolean; firstBadId: number | null }>('/v1/admin/audit/verify')]);
  return (
    <div className="grid g2">
      <div className="panel"><h2>Platform controls</h2>{guard(c) ? <p className="muted">Needs the security permission.</p> : !c.ok ? <ApiNotice error={c} /> : c.data.controls.map(x => (
        <div key={x.key} className="row" style={{ display: 'block' }}><b>{x.description ?? x.key}</b> <Tag gold={x.enabled}>{x.enabled ? 'On' : 'Off'}</Tag><div className="small muted">{x.key}{x.reason ? ` · ${x.reason}` : ''}</div>
          <Act path={`/v1/admin/controls/${x.key}`} back={back} bools={x.enabled ? ['enabled'] : []}>{x.enabled ? null : <input type="hidden" name="enabled:b" value="true" />}<input name="reason" required placeholder="Reason" aria-label="Reason" /><Btn kind="quiet">{x.enabled ? 'Turn off' : 'Turn on'}</Btn></Act></div>))}</div>
      <div className="panel"><h2>Audit log integrity</h2>{guard(v) ? <p className="muted">Needs the audit permission.</p> : !v.ok ? <ApiNotice error={v} /> : v.data.intact ? <p className="flash ok">The audit hash chain is intact.</p> : <p className="flash bad">The chain breaks at entry {v.data.firstBadId}.</p>}</div>
    </div>
  );
}

async function ContactInbox({ back, status }: { back: string; status: string }) {
  const r = await api<{ messages: any[] }>(`/v1/ecosystem/contact?status=${status}`);
  if (guard(r)) return <Denied />;
  if (!r.ok) return <ApiNotice error={r} />;
  const here = `${back}&status=${status}`;
  return (
    <>
      <nav className="chips">{['new', 'handled', 'spam'].map(s => <a key={s} className="chip" aria-current={s === status ? 'true' : undefined} href={`${back}&status=${s}`}>{human(s)}</a>)}</nav>
      <p className="small muted">Messages from the public contact page. Nothing is emailed automatically; reply from your own mailbox.</p>
      {r.data.messages.length ? r.data.messages.map(m => (
        <div key={m.id} className="panel"><h3>{m.name} <Tag gold>{human(m.topic)}</Tag></h3>
          <div className="small muted">{m.email}{m.phone ? ` · ${m.phone}` : ''}{m.businessName ? ` · ${m.businessName}` : ''} · {dateParts(m.createdAt).long} {dateParts(m.createdAt).time}</div>
          <p>{m.message}</p>{m.staffNote ? <p className="small">Staff note: {m.staffNote}</p> : null}
          <Act path={`/v1/ecosystem/contact/${m.id}`} back={here}><div className="grid g3"><Field label="Staff note" name="staffNote" />
            <Pick label="Mark as" name="status" required options={[['handled', 'Handled'], ['spam', 'Spam'], ['new', 'New']]} /><div style={{ alignSelf: 'end' }}><Btn kind="line">Save</Btn></div></div></Act>
        </div>)) : <Empty title="No messages here" />}
    </>
  );
}

const INTERVAL: Record<string, string> = { month: 'a month', year: 'a year', one_time: 'one time' };
const amount = (cents: number | null, interval: string | null) => cents == null ? 'Amount not set' : `${money(cents)} ${INTERVAL[interval ?? ''] ?? ''}`.trim();
const longDate = (iso: string | null) => iso ? dateParts(iso + 'T12:00:00').full : '';

async function MembershipAdmin({ back, q }: { back: string; q?: string }) {
  const r = await api<any>(`/v1/admin/membership${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  if (guard(r)) return <Denied />;
  if (!r.ok) return <ApiNotice error={r} />;
  const { types, drives, extensions, products, members, tiersEnforced, graceDays } = r.data;
  const open = drives.find((x: any) => x.status !== 'ended');
  const pastDrives = drives.filter((x: any) => x.status === 'ended');
  const typeName = new Map<string, string>(types.map((x: any) => [x.id, x.name]));
  const Products = ({ chosen }: { chosen: string[] }) => (
    <div className="grid g2"><input type="hidden" name="products:j" value="[]" />
      {products.map((p: any) => <label key={p.key} className="small chk"><input type="checkbox" name="products:a" value={p.key} defaultChecked={chosen.includes(p.key)} /> {p.label}</label>)}</div>);
  return (
    <>
      <div className="panel dark"><h2>Membership drive</h2>
        {open ? <>
          <p><b>{open.name}</b> <Tag gold>{open.status === 'active' ? (open.running ? 'Running' : 'Scheduled') : 'Draft'}</Tag></p>
          <div className="row"><span>Runs</span><span>{longDate(open.startsOn)} through {longDate(open.lastDay)}</span></div>
          <div className="row"><span>Length</span><span>{open.months} months{extensions.filter((e: any) => e.driveId === open.id).length ? `, extended ${extensions.filter((e: any) => e.driveId === open.id).length === 1 ? 'once' : extensions.filter((e: any) => e.driveId === open.id).length + ' times'}` : ''}</span></div>
          <div className="row"><span>Drive amount</span><span>{amount(open.priceCents, open.interval)}</span></div>
          <div className="row"><span>Access</span><span>Complete access to every product for every active member</span></div>
          <div className="row"><span>Members enrolled in the drive</span><span>{open.members}</span></div>
        </> : <p>No drive is set up. Set one up below. It runs 8 months unless you choose another length.</p>}
      </div>
      <div className="grid g2">
        {!open ? (
          <Act path="/v1/admin/membership/drives" back={back} className="panel"><h2>Set up the drive</h2>
            <Field label="Drive name" name="name" required defaultValue="Membership drive" />
            <div className="grid g2"><Field label="First day" name="startsOn" type="date" required /><Field label="Months" name="months:n" type="number" min={1} max={60} defaultValue={8} /></div>
            <div className="grid g2"><Field label="Drive amount in dollars (leave blank to keep it open)" name="priceCents:c" /><Pick label="Charged" name="interval" options={[['one_time', 'One time'], ['month', 'Monthly'], ['year', 'Yearly']]} /></div>
            <p className="small muted">Saving creates a draft. Members get complete access only once you start it, from the first day.</p>
            <Btn>Save the drive</Btn></Act>
        ) : (
          <div className="panel"><h2>Manage the drive</h2>
            {open.status === 'draft' ? <>
              <Act path={`/v1/admin/membership/drives/${open.id}`} back={back}>
                <Field label="Drive name" name="name" defaultValue={open.name} />
                <div className="grid g2"><Field label="First day" name="startsOn" type="date" defaultValue={open.startsOn} /><Field label="Months" name="months:n" type="number" min={1} max={60} defaultValue={open.months} /></div>
                <div className="grid g2"><Field label="Drive amount in dollars (blank keeps it open)" name="priceCents:c" defaultValue={open.priceCents == null ? '' : (open.priceCents / 100).toFixed(2)} /><Pick label="Charged" name="interval" defaultValue={open.interval ?? ''} options={[['one_time', 'One time'], ['month', 'Monthly'], ['year', 'Yearly']]} /></div>
                <Btn kind="line">Save changes</Btn></Act>
              <Act path={`/v1/admin/membership/drives/${open.id}/start`} back={back}><p className="small">Starting the drive gives every active member complete access from {longDate(open.startsOn)} through {longDate(open.lastDay)}.</p><Btn>Start the drive</Btn></Act>
            </> : <>
              {open.priceCents == null ? (
                <Act path={`/v1/admin/membership/drives/${open.id}`} back={back}><h3 style={{ marginTop: 18 }}>Set the drive amount</h3>
                  <div className="grid g2"><Field label="Amount in dollars" name="priceCents:c" required /><Pick label="Charged" name="interval" required options={[['one_time', 'One time'], ['month', 'Monthly'], ['year', 'Yearly']]} /></div>
                  <p className="small muted">Once set, the drive amount cannot be changed while the drive runs.</p><Btn kind="line">Set amount</Btn></Act>) : null}
              <Act path={`/v1/admin/membership/drives/${open.id}/extend`} back={back}><h3 style={{ marginTop: 18 }}>Extend the drive</h3>
                <p className="small muted">Add months, or pick a new last day. Fill in one of the two.</p>
                <div className="grid g2"><Pick label="Add months" name="months:n" options={[...[1, 2, 3, 4, 6, 8, 12].map(n => [String(n), `${n} month${n > 1 ? 's' : ''}`] as [string, string])]} /><Field label="Or new last day" name="lastDay" type="date" /></div>
                <Field label="Reason" name="reason" required placeholder="For example, approved by the board on its meeting date" />
                <Btn>Extend</Btn></Act>
              <Act path={`/v1/admin/membership/drives/${open.id}/end`} back={back}><h3 style={{ marginTop: 18 }}>End the drive</h3>
                <p className="small muted">Ending the drive returns members to the access of their membership type when tier access is on.</p>
                <Field label="Reason" name="reason" required />
                <label className="small chk"><input type="checkbox" required /> I understand complete access ends today.</label>
                <div style={{ marginTop: 10 }}><Btn kind="line">End the drive</Btn></div></Act>
            </>}
          </div>
        )}
        <div className="panel"><h2>Extension history</h2>
          {extensions.length ? extensions.map((e: any) => (
            <div key={e.id} className="row"><div><b>{longDate(e.oldEndsOn ? new Date(Date.parse(e.oldEndsOn) - 864e5).toISOString().slice(0, 10) : null)} to {longDate(new Date(Date.parse(e.newEndsOn) - 864e5).toISOString().slice(0, 10))}</b><div className="small muted">{e.reason} · {e.by} · {dateParts(e.at).long}</div></div></div>
          )) : <p className="muted">No extensions yet.</p>}
          {pastDrives.length ? <><h3 style={{ marginTop: 18 }}>Past drives</h3>{pastDrives.map((x: any) => <div key={x.id} className="row"><span>{x.name}, {longDate(x.startsOn)} through {longDate(x.lastDay)}</span><Tag>Ended</Tag></div>)}</> : null}
        </div>
      </div>

      <div className="panel"><h2>Membership levels</h2>
        <div className="row"><div><b>Tier access</b><div className="small muted">{tiersEnforced ? 'On. Outside a drive, members use only the products their type includes.' : 'Off. Every active member can use every product. Turn it on once the levels and their products are final.'}</div></div>
          <Act path="/v1/admin/membership/settings" back={back} bools={['tiersEnforced']}>{tiersEnforced ? null : <input type="hidden" name="tiersEnforced:b" value="true" />}<Btn kind={tiersEnforced ? 'line' : 'gold'}>{tiersEnforced ? 'Turn tier access off' : 'Turn tier access on'}</Btn></Act></div>
        <div className="row" data-testid="grace-days"><div><b>Dues grace period</b><div className="small muted">{graceDays ? `${graceDays} day${graceDays === 1 ? '' : 's'} after the paid-through date. During it the member stays in good standing and is shown as in the grace period; after it the membership lapses. Complimentary memberships are not affected.` : 'None. A membership lapses the day after its paid-through date. Complimentary memberships are not affected.'}</div></div>
          <Act path="/v1/admin/membership/settings" back={back}><input type="number" name="graceDays:n" min={0} max={90} required defaultValue={graceDays ?? 0} aria-label="Grace period in days" style={{ width: 90 }} /> <Btn kind="line">Save grace period</Btn></Act></div>
        <p className="small muted" data-testid="levels-explain">Like a chamber of commerce, you can offer up to eight levels at once, for example by business size. Each level is charged monthly unless you choose yearly, and dues renew automatically on the member&apos;s card. Amounts stay open until you enter them, and an open amount is never charged.</p>
      </div>
      <div className="grid g3">
        {(() => { const firstEmpty = [1, 2, 3, 4, 5, 6, 7, 8].find(r => !types.some((x: any) => x.tierRank === r));
          return [1, 2, 3, 4, 5, 6, 7, 8].filter(r => r <= 3 || types.some((x: any) => x.tierRank === r) || r === firstEmpty); })().map(rank => {
          const list = types.filter((x: any) => x.tierRank === rank);
          const cur = list.find((x: any) => x.active) ?? list[0];
          return (
            <div key={rank} className="panel" data-testid={`level-${rank}`}><div className="eyebrow">Level {rank}</div>
              {cur ? <>
                <h3>{cur.name} {cur.active ? <Tag gold>Offered</Tag> : <Tag>Not offered</Tag>}</h3>
                <div className="small muted">{amount(cur.priceCents, cur.interval)} · {cur.members} members</div>{cur.whoFor ? <div className="small">For {cur.whoFor}</div> : null}
                <Act path={`/v1/admin/membership/types/${cur.id}`} back={back}>
                  <Field label="Name" name="nameEn" defaultValue={cur.name} />
                  <Field label="Name in Spanish" name="nameEs" defaultValue={cur.nameEs ?? ''} />
                  <Field label="Who it is for (for example, businesses with 1 to 5 employees)" name="whoFor" defaultValue={cur.whoFor ?? ''} />
                  <Field label="Description" name="descriptionEn" type="textarea" rows={2} defaultValue={cur.description ?? ''} />
                  {cur.amountOpen ? <div className="grid g2"><Field label="Amount in dollars (blank keeps it open)" name="priceCents:c" /><Pick label="Charged" name="interval" options={[['month', 'Monthly'], ['year', 'Yearly']]} /></div> : null}
                  <h3 style={{ marginTop: 10 }}>Products included</h3>
                  <Products chosen={cur.products.map((p: any) => p.key)} />
                  <div style={{ marginTop: 10 }}><Btn kind="line">Save level {rank}</Btn></div></Act>
                <Act path={`/v1/admin/membership/types/${cur.id}/offer`} back={back} bools={['active']}>{cur.active ? null : <input type="hidden" name="active:b" value="true" />}<Btn kind={cur.active ? 'quiet' : 'gold'}>{cur.active ? 'Stop offering' : 'Offer this level'}</Btn></Act>
              </> : (
                <Act path="/v1/admin/membership/types" back={back}><input type="hidden" name="tierRank:n" value={rank} />
                  <Field label="Name" name="nameEn" required />
                  <Field label="Name in Spanish" name="nameEs" />
                  <Field label="Who it is for (for example, businesses with 1 to 5 employees)" name="whoFor" />
                  <Field label="Description" name="descriptionEn" type="textarea" rows={2} />
                  <div className="grid g2"><Field label="Amount in dollars (blank keeps it open)" name="priceCents:c" /><Pick label="Charged" name="interval" options={[['month', 'Monthly'], ['year', 'Yearly']]} /></div>
                  <h3 style={{ marginTop: 10 }}>Products included</h3>
                  <Products chosen={[]} />
                  <div style={{ marginTop: 10 }}><Btn>Save level {rank}</Btn></div></Act>)}
            </div>);
        })}
      </div>

      <div className="panel"><h2>Members</h2>
        <form method="get" action="/portal/admin" className="btns" data-testid="membership-search"><input type="hidden" name="tab" value="membership" />
          <input name="q" defaultValue={q ?? ''} aria-label="Find a member by business name" placeholder="Business name" maxLength={120} /> <button className="btn quiet" type="submit">Find</button>
          {q ? <a className="btn quiet" href="/portal/admin?tab=membership">Show all</a> : null}</form>
        <p className="small muted">{r.data.membersTotal > members.length ? `Showing ${members.length} of ${r.data.membersTotal} members${q ? ' that match' : ''}. Find a member by business name to see the rest.` : `${r.data.membersTotal} ${r.data.membersTotal === 1 ? 'member' : 'members'}${q ? ` matching “${q}”` : ''}.`}</p>
        <p className="small muted">Record drive dues received by check, cash or bank transfer. Card payments stay off until approved. Let in for free gives a member standing with no dues and no renewal reminders, with complete access or the access of one membership type. Enter the reason, and a last free day if there is one. When the free period ends, on that day or when ended here, the member returns to their own type, and to paid standing if dues they paid still run.</p>
        {members.length ? members.map((m: any) => (
          <div key={m.businessId} className="row"><div><b>{m.name}</b> <Tag>{human(m.status)}</Tag> {m.driveId ? <Tag gold>Drive member</Tag> : null} {m.complimentary ? <Tag gold>Complimentary</Tag> : null} {m.grace ? <span data-testid="roster-grace"><Tag gold>{`Grace period until ${longDate(m.grace.lastDay)}`}</Tag></span> : null}<div className="small muted">{m.planId ? typeName.get(m.planId) ?? 'Earlier plan' : 'No type chosen'}{m.complimentary ? ` · no dues${m.complimentary.until ? ` through ${longDate(m.complimentary.until)}` : ' until ended'} · ${m.complimentary.access === 'complete' ? 'complete access' : `access of ${typeName.get(m.planId) ?? 'the chosen type'}`} · no renewal reminders · ${m.complimentary.category && m.complimentary.category !== 'other' ? freeReasonLabel(m.complimentary.category) + ': ' : ''}${m.complimentary.reason}` : m.paidThrough ? ` · paid through ${longDate(m.paidThrough)}` : ''}</div>
            {m.complimentary ? (
              <Act path={`/v1/admin/membership/complimentary/${m.businessId}/end`} back={back} inline><input name="reason" required minLength={5} aria-label="Reason for ending the free membership" /> <Btn kind="quiet">End free membership</Btn></Act>
            ) : m.status !== 'suspended' ? (
              <Act path={`/v1/admin/membership/complimentary/${m.businessId}`} back={back} inline>
                <select name="category" required defaultValue="" aria-label="Why it is free"><option value="" disabled>Why it is free</option>{FREE_REASONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                <input name="reason" required minLength={5} aria-label="Reason for letting this member in for free" /> <input type="date" name="until" aria-label="Last free day (blank for no end date)" />
                <select name="access" defaultValue="complete" aria-label="Access while free"><option value="complete">Complete access</option><option value="type">Access of a membership type</option></select>
                <select name="planId" defaultValue="" aria-label="Membership type for type access"><option value="">Membership type</option>{types.filter((x: any) => x.tierRank).map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select> <Btn kind="quiet">Let in for free</Btn></Act>) : null}</div>
            {open?.running ? (
              <Act path={`/v1/admin/membership/enroll/${m.businessId}`} back={back} inline>
                <input type="date" name="paidThrough" required aria-label="Paid through" /> <input name="reference" required placeholder="Check or receipt number" aria-label="Reference" />
                <select name="planId" defaultValue={m.planId ?? ''} aria-label="Membership type"><option value="">Type after the drive</option>{types.filter((x: any) => x.active).map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select> <Btn kind="quiet">Record drive dues</Btn></Act>) : null}
          </div>)) : <p className="muted">No members yet.</p>}
      </div>
    </>
  );
}

// RR-102 (S25-0802, S25-0604): show, hide, order and rename the homepage sections. The hero always shows first.
async function HomepageSections({ back }: { back: string }) {
  const r = await api<{ sections: { key: string; label: string; heading: string; defaultHeading: string; visible: boolean; position: number; updatedAt: string | null }[] }>('/v1/site/homepage');
  if (!r.ok) return <ApiNotice error={r} />;
  const secs = r.data.sections;
  return (
    <Act path="/v1/site/homepage" method="PUT" back={back} className="panel" bools={secs.map(x => `show_${x.key}`)}><h2>Homepage sections</h2>
      <p className="small muted">The welcome area with the application form always shows first. Below it, sections show in the order of their numbers. A blank heading uses the standard one. Each save is recorded in the audit log.</p>
      {secs.map(x => (
        <div key={x.key} className="grid g3" data-testid={`homepage-section-${x.key}`} style={{ alignItems: 'end', padding: '6px 0' }}>
          <label className="small chk"><input type="checkbox" name={`show_${x.key}:b`} value="true" defaultChecked={x.visible} /> Show {x.label}</label>
          <Field label={`Order for ${x.label}`} name={`pos_${x.key}:n`} type="number" min={1} max={50} defaultValue={String(x.position)} required />
          <Field label={`Heading for ${x.label}`} name={`head_${x.key}`} defaultValue={x.heading === x.defaultHeading ? '' : x.heading} placeholder={x.defaultHeading} />
        </div>))}
      <Btn>Save homepage sections</Btn>
    </Act>
  );
}

// RR-103 (S25-0599, S25-0602, S25-0603): every industry community, and the government bids and grant opportunities posted in them, in one place.
async function CommunitiesAdmin({ back, kind, status }: { back: string; kind: 'bid' | 'grant'; status: string }) {
  const [ov, op] = await Promise.all([api<{ communities: any[] }>('/v1/communities/admin/overview'), api<{ opportunities: any[] }>(`/v1/communities/admin/opportunities?kind=${kind}&status=${status}`)]);
  const here = `/portal/admin?tab=communities&kind=${kind}&status=${status}`;
  const when = (d: string | null) => d ? dateParts(d).full : 'Never';
  return (
    <>
      {guard(ov) ? <Denied /> : !ov.ok ? <ApiNotice error={ov} /> : (
        <div className="panel"><h2>Industry communities</h2>
          <p className="small muted">Create a community and name its moderators and sponsors from <a href="/portal/communities">Industry Communities</a>. Archiving hides a community and its messaging room from members; nothing is deleted.</p>
          {ov.data.communities.length ? ov.data.communities.map(c => (
            <div key={c.id} className="row" data-testid="admin-community"><div><b><a href={`/portal/communities/${c.slug}`}>{c.name}</a></b> <Tag gold={c.status === 'active'}>{human(c.status)}</Tag>
              <div className="small muted">{c.members} members · {c.moderators.length ? `moderators ${c.moderators.join(', ')}` : 'no moderator named'} · {c.sponsors} sponsors · {c.resources} resources</div>
              <div className="small muted">{c.topics} topics ({c.lockedTopics} locked) · removed by moderators: {c.removedTopics} topics, {c.removedReplies} replies · open: {c.openBids} bids, {c.openGrants} grants{c.uncheckedSources ? ` · ${c.uncheckedSources} sources not checked in 30 days` : ''} · last activity {when(c.lastActivity)}</div></div>
              <Act path={`/v1/communities/${c.id}`} method="PATCH" back={here}><input type="hidden" name="status" value={c.status === 'active' ? 'archived' : 'active'} /><Btn kind="quiet">{c.status === 'active' ? 'Archive' : 'Restore'}</Btn></Act></div>
          )) : <p className="muted">No communities yet.</p>}
        </div>)}
      <div className="panel"><h2>Government bids and grant opportunities</h2>
        <p className="small muted">Posted by community moderators, each with its official source. Tracking counts are how many member businesses saved it to their bidding portal or grant leads; their own records stay private.</p>
        <div className="btns">
          {([['bid', 'Government bids'], ['grant', 'Grant opportunities']] as const).map(([k, l]) => <a key={k} className={`btn ${k === kind ? '' : 'line'}`} href={`/portal/admin?tab=communities&kind=${k}&status=${status}`}>{l}</a>)}
          {(['open', 'closed', 'withdrawn', 'all'] as const).map(s => <a key={s} className={`btn ${s === status ? '' : 'quiet'}`} href={`/portal/admin?tab=communities&kind=${kind}&status=${s}`}>{human(s)}</a>)}
        </div>
        {guard(op) ? <Denied /> : !op.ok ? <ApiNotice error={op} /> : op.data.opportunities.length ? op.data.opportunities.map(o => (
          <div key={o.id} className="row" data-testid="admin-opportunity"><div><b>{o.title}</b> <Tag gold={o.status === 'open'}>{human(o.status)}</Tag>{o.sourceStale ? <> <Tag>Source check due</Tag></> : null}
            <div className="small muted">{o.issuer}{o.level ? ` · ${human(o.level)}` : ''}{o.number ? ` · ${o.number}` : ''} · {o.community}{o.dueAt ? ` · due ${dateParts(o.dueAt).full}` : ''}{o.estValueCents !== null ? ` · estimated ${money(o.estValueCents)}` : ''}</div>
            <div className="small muted"><a href={o.sourceUrl} rel="noopener noreferrer" target="_blank">Official source</a> · checked {when(o.sourceCheckedAt)}{o.checkedBy ? ` by ${o.checkedBy}` : ''} · posted by {o.postedBy ?? 'a moderator'} · tracked by {o.tracked} {o.tracked === 1 ? 'business' : 'businesses'}</div></div>
            <div className="btns">
              <Act path={`/v1/communities/${o.communityId}/opportunities/${o.id}`} back={here}><input type="hidden" name="sourceChecked:b" value="true" /><Btn kind="line">I checked the source today</Btn></Act>
              <Act path={`/v1/communities/${o.communityId}/opportunities/${o.id}`} back={here}><select name="status" defaultValue={o.status} aria-label={`Status for ${o.title}`}>{['open', 'closed', 'withdrawn'].map(s => <option key={s} value={s}>{human(s)}</option>)}</select> <Btn kind="quiet">Update</Btn></Act></div></div>
        )) : <p className="muted">Nothing here for this view.</p>}
      </div>
    </>
  );
}

// RR-106 (S25-0607): the security incident register. Status moves only through a note, so every change carries who, when and why.
const INC_CATS: [string, string][] = [['account_compromise', 'Account compromise'], ['unauthorized_access', 'Unauthorized access'], ['data_exposure', 'Data exposure'], ['phishing', 'Phishing'],
  ['malware', 'Malware'], ['integration_compromise', 'Integration compromise'], ['payment_fraud', 'Payment fraud'], ['service_outage', 'Service outage'], ['other', 'Other']];
const INC_SEV: [string, string][] = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['critical', 'Critical']];
async function Incidents({ status, incident }: { status: string; incident?: string }) {
  const r = await api<{ counts: Record<string, number>; owners: { userId: string; name: string }[]; incidents: any[] }>(`/v1/admin/incidents?status=${status}`);
  if (guard(r)) return <Denied />;
  if (!r.ok) return <ApiNotice error={r} />;
  const here = `/portal/admin?tab=incidents&status=${status}`;
  const owners: [string, string][] = r.data.owners.map(o => [o.userId, o.name]);
  const catName = (k: string) => INC_CATS.find(c => c[0] === k)?.[1] ?? human(k);
  const d = incident ? await api<{ incident: any; notes: any[] }>(`/v1/admin/incidents/${incident}`) : null;
  const at = (x: string | null) => x ? `${dateParts(x).full} ${dateParts(x).time}` : '';
  return (
    <>
      {d ? (!d.ok ? <ApiNotice error={d} /> : (() => { const i = d.data.incident; const back = `${here}&incident=${i.id}`; return (
        <div className="panel" data-testid="incident-detail"><h2>{i.title}</h2>
          <p><Tag gold={i.status === 'open'}>{human(i.status)}</Tag> <Tag>{human(i.severity)}</Tag> {catName(i.category)}</p>
          <p className="small muted">Detected {at(i.detectedAt)} · reported by {i.reportedBy}{i.owner ? ` · owner ${i.owner}` : ' · no owner'}{i.affectedUsers !== null ? ` · ${i.affectedUsers} people affected` : ''}{i.affectedRecords !== null ? ` · ${i.affectedRecords} records affected` : ''}</p>
          <p className="small muted">{[i.containedAt && `Contained ${at(i.containedAt)}`, i.resolvedAt && `Resolved ${at(i.resolvedAt)}`, i.closedAt && `Closed ${at(i.closedAt)}`].filter(Boolean).join(' · ')}</p>
          <p>{i.summary}</p>
          <h3>Notes</h3>
          {d.data.notes.length ? d.data.notes.map(n => (
            <div key={n.id} className="row" data-testid="incident-note"><div><div className="small muted">{at(n.at)} · {n.author}{n.statusTo ? ` · ${human(n.statusFrom)} to ${human(n.statusTo)}` : ''}</div><p>{n.body}</p></div></div>
          )) : <p className="muted">No notes yet.</p>}
          <div className="grid g2">
            <Act path={`/v1/admin/incidents/${i.id}/notes`} back={back} className="panel"><h3>Add a note</h3>
              <Field label="Note" name="body" type="textarea" rows={3} required />
              <Pick label="Change status to" name="status" options={i.status === 'closed' ? [['open', 'Reopen']] : [['open', 'Open'], ['contained', 'Contained'], ['resolved', 'Resolved'], ['closed', 'Closed']].filter(x => x[0] !== i.status) as [string, string][]} />
              <p className="small muted">Leave the status blank to keep it {human(i.status).toLowerCase()}. Notes are kept as written and cannot be changed later.</p>
              <Btn>Add note</Btn></Act>
            <Act path={`/v1/admin/incidents/${i.id}`} method="PATCH" back={back} className="panel"><h3>Details</h3>
              <Pick label="Severity" name="severity" options={INC_SEV} defaultValue={i.severity} required />
              <Pick label="Owner" name="ownerUserId" options={owners} defaultValue={i.ownerUserId ?? ''} />
              <div className="grid g2"><Field label="People affected" name="affectedUsers:n" type="number" min={0} defaultValue={i.affectedUsers ?? ''} /><Field label="Records affected" name="affectedRecords:n" type="number" min={0} defaultValue={i.affectedRecords ?? ''} /></div>
              <Btn kind="line">Save details</Btn></Act>
          </div>
          <p className="small"><a href={here}>Back to the list</a> · Suspending accounts, disabling an integration and pausing payments are on the <a href="/portal/admin?tab=controls">Controls and audit</a> tab.</p>
        </div>); })()) : null}
      <div className="grid g2">
        <div className="panel"><h2>Security incidents</h2>
          <div className="btns">{([['active', 'Open and contained'], ['open', 'Open'], ['contained', 'Contained'], ['resolved', 'Resolved'], ['closed', 'Closed'], ['all', 'All']] as const).map(([k, l]) =>
            <a key={k} className={`btn ${k === status ? '' : 'quiet'}`} href={`/portal/admin?tab=incidents&status=${k}`}>{l}{k in r.data.counts ? ` (${r.data.counts[k]})` : ''}</a>)}</div>
          {r.data.incidents.length ? r.data.incidents.map(i => (
            <div key={i.id} className="row" data-testid="incident"><div><b><a href={`${here}&incident=${i.id}`}>{i.title}</a></b> <Tag gold={i.status === 'open'}>{human(i.status)}</Tag> <Tag>{human(i.severity)}</Tag>
              <div className="small muted">{catName(i.category)} · detected {at(i.detectedAt)}{i.owner ? ` · owner ${i.owner}` : ''} · {i.notes} {i.notes === 1 ? 'note' : 'notes'}</div></div></div>
          )) : <p className="muted">No incidents in this view.</p>}
        </div>
        <Act path="/v1/admin/incidents" back={here} next={`${here}&incident={id}`} className="panel"><h2>Record an incident</h2>
          <Field label="Title" name="title" required />
          <div className="grid g2"><Pick label="Category" name="category" options={INC_CATS} required /><Pick label="Severity" name="severity" options={INC_SEV} required /></div>
          <Field label="Detected (Central time)" name="detectedAt:dt" type="datetime-local" required />
          <Field label="What happened" name="summary" type="textarea" rows={4} required />
          <div className="grid g2"><Field label="People affected" name="affectedUsers:n" type="number" min={0} /><Field label="Records affected" name="affectedRecords:n" type="number" min={0} /></div>
          <Pick label="Owner" name="ownerUserId" options={owners} />
          <Btn>Record incident</Btn></Act>
      </div>
    </>
  );
}

// RR-107 (S25-0608): one read of how the platform is running. Figures only.
async function SystemHealth() {
  const r = await api<any>('/v1/admin/system-health');
  if (guard(r)) return <Denied />;
  if (!r.ok) return <ApiNotice error={r} />;
  const h = r.data;
  const at = (x: string | null) => x ? `${dateParts(x).full} ${dateParts(x).time}` : 'Never';
  const mb = (b: number) => `${(b / 1048576).toFixed(1)} MB`;
  return (
    <>
      <div className="panel" data-testid="health-summary"><h2>System health</h2>
        <p><Tag gold={h.status === 'ok'}>{h.status === 'ok' ? 'Everything checked is working' : 'Needs attention'}</Tag> <span className="small muted">Checked {at(h.checkedAt)}. Reload the page to check again.</span></p>
        {h.attention.length ? <ul data-testid="health-attention">{h.attention.map((a: string) => <li key={a}>{a}</li>)}</ul> : null}
        <div className="grid g4">
          <Stat label="Database response" n={`${h.database.responseMs} ms`} />
          <Stat label="Database size" n={mb(h.database.sizeBytes)} />
          <Stat label="Migrations applied" n={String(h.migrations.applied)} />
          <Stat label="Audit log chain" n={h.audit.intact ? 'Intact' : `Broken at entry ${h.audit.firstBadId}`} />
        </div>
        <p className="small muted">Latest migration {h.migrations.latest}, applied {at(h.migrations.latestAt)}. PostgreSQL {h.database.version}.</p>
      </div>
      <div className="panel" data-testid="health-jobs"><h2>Background jobs</h2>
        <p className="small muted">Reminders, scheduled posts, monthly reports, expiries and outgoing messages run as background jobs. A queue is behind when a job has waited more than 15 minutes past its start time, which usually means the worker is not running.</p>
        <table className="table small"><thead><tr><th>Queue</th><th>Waiting</th><th>Running</th><th>Failed, 24 hours</th><th>Completed, 24 hours</th><th>Oldest due</th><th>Last completed</th></tr></thead>
          <tbody>{h.jobs.map((j: any) => <tr key={j.name} data-testid={`job-${j.name}`}><td>{j.name} {j.behind ? <Tag>Behind</Tag> : null}</td><td>{j.waiting}</td><td>{j.running}</td><td>{j.failed24h}</td><td>{j.completed24h}</td><td>{j.oldestDue ? at(j.oldestDue) : ''}</td><td>{at(j.lastCompleted)}</td></tr>)}</tbody></table>
      </div>
      <div className="grid g2">
        <div className="panel" data-testid="health-messages"><h2>Outgoing email and texts</h2>
          <p>{h.messages.queued} queued · {h.messages.held} held · {h.messages.failed} failed or bounced · {h.messages.sent24h} sent in the last 24 hours</p>
          {h.messages.oldestQueued ? <p className="small muted">Oldest queued {at(h.messages.oldestQueued)}.</p> : null}
          <h2>Emergency controls on</h2>
          {h.controlsOn.length ? h.controlsOn.map((c: any) => <p key={c.key}><b>{c.key}</b> since {at(c.since)}. {c.reason}</p>) : <p className="muted">None. Controls are on the <a href="/portal/admin?tab=controls">Controls and audit</a> tab.</p>}
        </div>
        <div className="panel" data-testid="health-services"><h2>Outside services</h2>
          <p className="small muted">Read from the server settings only. Nothing here contacts a provider, so no connection is marked checked.</p>
          {h.services.map((s: any) => <div key={s.key} className="row" data-testid="health-service" data-key={s.key}><div><b>{s.label}</b><div className="small muted">{s.note}</div>{s.detail ? <div className="small">{s.detail}</div> : null}</div>
            <div className="small" style={{ textAlign: 'right' }}>{s.configured ? <Tag gold>Credentials set</Tag> : <Tag>No credentials</Tag>}{s.paused ? <Tag>Paused by an emergency control</Tag> : null}<div className="muted">Connection not checked</div></div></div>)}
          <p className="small muted">These settings change only on the server. Nothing paid or live is turned on from here.</p>
        </div>
      </div>
    </>
  );
}

// RR-110 (S25-0609): every business's spotlights, events, sponsor campaigns and promotions on one month view, Central time.
const CAL_TYPE: Record<string, string> = { spotlight: 'Spotlight', event: 'Event', campaign: 'Sponsor campaign', post: 'Promotion' };
async function NetworkCalendar({ month: m }: { month?: string }) {
  const dk = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(m ?? '') ? m! : dk(new Date().toISOString()).slice(0, 7);
  const r = await api<{ counts: Record<string, number>; items: any[] }>(`/v1/admin/publishing-calendar?month=${month}`);
  if (guard(r)) return <Denied />;
  if (!r.ok) return <ApiNotice error={r} />;
  const [y, mo] = month.split('-').map(Number) as [number, number];
  const first = new Date(Date.UTC(y, mo - 1, 1)), days = new Date(Date.UTC(y, mo, 0)).getUTCDate(), lead = first.getUTCDay();
  const shift = (d: number) => { const x = new Date(Date.UTC(y, mo - 1 + d, 1)); return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}`; };
  const label = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(first);
  const byDay = new Map<string, any[]>();
  for (const i of r.data.items) { const k = dk(i.at); byDay.set(k, [...(byDay.get(k) ?? []), i]); }
  const what = (i: any) => `${CAL_TYPE[i.type]}${i.marker === 'end' ? ' ends' : ''}`;
  return (
    <div className="panel" data-testid="network-calendar"><h2>Publishing calendar</h2>
      <p className="small muted">Spotlight of the Month, events, sponsor ad campaigns, and scheduled or published promotions and public announcements from every business, by day in Central time. This month: {r.data.counts.spotlight} spotlights, {r.data.counts.event} events, {r.data.counts.campaign} campaigns starting, {r.data.counts.post} promotions.</p>
      <div className="btns" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <a className="btn btn-quiet" href={`/portal/admin?tab=calendar&month=${shift(-1)}`}>Previous month</a>
        <h3 style={{ margin: 0 }} data-testid="calendar-month">{label}</h3>
        <a className="btn btn-quiet" href={`/portal/admin?tab=calendar&month=${shift(1)}`}>Next month</a>
      </div>
      <div className="cal" role="grid" aria-label={label}>
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => <div key={d} className="cal-h" role="columnheader">{d}</div>)}
        {Array.from({ length: lead }, (_, i) => <div key={'x' + i} className="cal-d off" />)}
        {Array.from({ length: days }, (_, i) => {
          const k = `${month}-${String(i + 1).padStart(2, '0')}`;
          return (
            <div key={k} className="cal-d" role="gridcell"><span className="cal-n">{i + 1}</span>
              {(byDay.get(k) ?? []).map(it => {
                const body = <>{what(it)} · {human(it.status)}<br />{String(it.title).slice(0, 48)}</>;
                return <div key={it.type + it.id + it.marker} className={`cal-i ${it.type === 'event' ? 'event' : 'post'} ${it.status}`} title={`${it.title} · ${it.business}`} data-testid="calendar-item">
                  {it.link ? <a href={it.link}>{body}</a> : body}</div>;
              })}
            </div>);
        })}
      </div>
    </div>
  );
}

const REF_SOURCE: Record<string, string> = { direct: 'Direct', directory: 'Directory', request: 'Request board', event: 'Event', matchmaker: 'Matchmaker', social: 'Social feed', spotlight: 'Spotlight',
  storefront: 'Storefront', qr: 'QR code', email_campaign: 'Email campaign', introduction: 'Introduction', bid: 'Government bid', grant: 'Grant', website: 'Website', sponsor: 'Sponsor' };
// RR-117 (C21-0139; matching member app R-122): active members and how far each has got, from the five steps anyone can see. Event
// sign-ups, CRM contacts and invitations are private to the member and are left out.
async function Onboarding() {
  const r = await api<{ total: number; members: any[] }>('/v1/onboarding/admin');
  if (guard(r)) return <Denied />;
  if (!r.ok) return <ApiNotice error={r} />;
  const yn = (v: boolean) => (v ? 'Yes' : 'No');
  // RR-129 (S25-0393): the wording of the members' invitation messages.
  const tp = await api<{ templates: Record<string, string | null>; standard: Record<string, string>; placeholders: string[] }>('/v1/onboarding/invite-templates');
  return (
    <>
    {tp.ok ? <Act path="/v1/onboarding/invite-templates" method="PUT" back="/portal/admin?tab=onboarding" className="panel"><div data-testid="invite-templates"><h2>Invitation messages</h2>
      <p className="small muted">Members see these on their Referral tab, filled in with their own details, and send them from their own email, messages or social accounts. Placeholders: {tp.data.placeholders.join(', ')}. Every message must include {'{link}'}. Leave a field blank to use the standard wording shown in it.</p>
      <Field label="Email subject" name="emailSubject" defaultValue={tp.data.templates.emailSubject ?? ''} placeholder={tp.data.standard.emailSubject} />
      <Field label="Email message" name="emailBody" type="textarea" rows={7} defaultValue={tp.data.templates.emailBody ?? ''} placeholder={tp.data.standard.emailBody} />
      <Field label="Text message, up to 320 characters" name="text" type="textarea" rows={3} defaultValue={tp.data.templates.text ?? ''} placeholder={tp.data.standard.text} />
      <Field label="Social media post" name="social" type="textarea" rows={3} defaultValue={tp.data.templates.social ?? ''} placeholder={tp.data.standard.social} />
      <Btn>Save invitation messages</Btn></div></Act> : null}
    <div className="panel" data-testid="onboarding-admin"><h2>Onboarding</h2>
      <p className="small muted">Active members, least complete first. Only the steps anyone on THE NET can see are shown: profile, logo or photo, social links, first post and community. Event sign-ups, CRM contacts and invitations stay private.</p>
      {r.data.members.length ? <table className="table small"><thead><tr><th>Member</th><th>Approved</th><th>Profile</th><th>Logo or photo</th><th>Social links</th><th>First post</th><th>Community</th><th>Steps done</th><th>Invited by</th></tr></thead>
        <tbody>{r.data.members.map(m => <tr key={m.businessId} data-testid="onboarding-row"><td>{m.slug ? <a href={`/m/${m.slug}`}>{m.name}</a> : m.name}</td><td>{m.approvedAt ? dateParts(m.approvedAt).full : 'Not recorded'}</td>
          <td>{yn(m.steps.profile)}</td><td>{yn(m.steps.logo)}</td><td>{yn(m.steps.social)}</td><td>{yn(m.steps.firstPost)}</td><td>{yn(m.steps.community)}</td>
          <td>{m.stepsDone} of {r.data.total}</td><td>{m.invitedBy ?? 'No one recorded'}</td></tr>)}</tbody></table> : <Empty title="No active members yet" />}
    </div>
    </>
  );
}

// RR-118 (S25-0598): central management of CRM permissions: what each role can do, every business team, role changes and removals with a
// reason, and break-glass access grants.
const CRM_ROLE_LABEL: Record<string, string> = { owner: 'Owner', manager: 'Manager', sales_rep: 'Sales representative', assistant: 'Assistant', finance: 'Finance' };
async function CrmPermissions({ q }: { q?: string }) {
  const back = `/portal/admin?tab=crmperms${q ? `&q=${encodeURIComponent(q)}` : ''}`;
  const r = await api<any>(`/v1/admin/crm-permissions${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  if (guard(r)) return <Denied />;
  if (!r.ok) return <ApiNotice error={r} />;
  const d = r.data;
  const when = (iso: string) => { const x = dateParts(iso); return `${x.full} at ${x.time}`; };
  return (<>
    <div className="panel" data-testid="crm-roles"><h2>What each CRM role can do</h2>
      <table className="table small"><thead><tr><th>Role</th><th>Reads</th><th>Adds and changes</th><th>Also</th>{d.canSeeTeams ? <th>People with this role</th> : null}</tr></thead>
        <tbody>{d.roles.map((x: any) => <tr key={x.role}><td>{x.label}</td><td>{x.read}</td><td>{x.write}</td><td>{x.other}</td>{d.canSeeTeams ? <td>{d.counts[x.role]}</td> : null}</tr>)}</tbody></table>
      <p className="small muted">Each business owner manages their own team on My Profile. The office can change a person's role or remove their access here with a written reason, kept in the audit log. The owner is never changed here.</p></div>
    {d.canSeeTeams ? <div className="panel" data-testid="crm-teams"><h2>Business teams</h2>
      <form className="row" style={{ borderBottom: 0, gap: 8 }} action="/portal/admin"><input type="hidden" name="tab" value="crmperms" />
        <input name="q" defaultValue={q ?? ''} aria-label="Search businesses or people" placeholder="Business or person" /><button className="btn btn-line">Search</button></form>
      {d.teams.length ? d.teams.map((b: any) => <div key={b.businessId} className="row" data-testid="crm-team" style={{ alignItems: 'flex-start' }}><div style={{ flex: 1 }}>
        <b>{b.slug && b.listed ? <a href={`/m/${b.slug}`} data-testid="crm-team-page">{b.name}</a> : <span data-testid="crm-team-name">{b.name}</span>}</b>{b.listed ? null : <span className="small muted"> Not in the directory yet</span>}
        {b.people.map((p: any) => <div key={p.userId} className="row" data-testid="crm-team-person" data-role={p.role} style={{ alignItems: 'center' }}><span>{p.name} <Tag>{CRM_ROLE_LABEL[p.role] ?? p.role}</Tag></span>
          {d.canChange && p.role !== 'owner' ? <Act path="/v1/admin/crm-permissions/members" back={back} inline><input type="hidden" name="businessId" value={b.businessId} /><input type="hidden" name="userId" value={p.userId} />
            <select name="role" aria-label={`New CRM role for ${p.name}`} defaultValue={p.role} required>{['manager', 'sales_rep', 'assistant', 'finance'].map(k => <option key={k} value={k}>{CRM_ROLE_LABEL[k]}</option>)}<option value="remove">Remove access</option></select>
            <input name="reason" aria-label={`Reason for ${p.name}`} placeholder="Reason (kept in the audit log)" required minLength={10} /><Btn kind="line">Save</Btn></Act> : null}</div>)}
      </div></div>) : <Empty title="No teams match" />}</div> : null}
    <div className="panel" data-testid="access-grants"><h2>Break-glass access to member CRMs</h2>
      <p className="small muted">Time-limited access an administrator took to a member's private CRM, with the reason given. {d.canRevokeGrants ? 'A security administrator can end active access early.' : 'You see the access you took yourself.'}</p>
      {d.grants.length ? <table className="table small"><thead><tr><th>Business</th><th>Administrator</th><th>Reason</th><th>Started</th><th>Ends</th><th>Status</th></tr></thead>
        <tbody>{d.grants.map((g: any) => <tr key={g.id} data-testid="access-grant"><td>{g.business}</td><td>{g.admin}</td><td>{g.reason}</td><td>{when(g.createdAt)}</td><td>{when(g.expiresAt)}</td>
          <td>{g.active ? <>Active{d.canRevokeGrants ? <Act path={`/v1/admin/crm-permissions/grants/${g.id}/revoke`} back={back}><input name="reason" aria-label="Reason to end access" placeholder="Reason" required minLength={10} /><Btn kind="quiet">End access now</Btn></Act> : null}</>
            : g.revokedAt ? `Ended early ${when(g.revokedAt)}` : 'Expired'}</td></tr>)}</tbody></table> : <p className="muted">No access grants.</p>}
    </div>
  </>);
}

// RR-119 (S25-0611): how many different administrators must approve each kind of item, and items waiting for a second approval.
const KIND_LINK: Record<string, string> = { membership_application: '/portal/admin?tab=applications', course: '/portal/admin?tab=courses', event: '/portal/admin?tab=approvals' };
async function ApprovalWorkflows() {
  const r = await api<any>('/v1/admin/approval-workflows');
  if (guard(r)) return <Denied />;
  if (!r.ok) return <ApiNotice error={r} />;
  const d = r.data; const back = '/portal/admin?tab=approvals';
  const evq = await api<{ approvalsRequired: number; events: any[] }>('/v1/events/review-queue');
  return (<>
    <div className="panel" data-testid="approval-policies"><h2>Approval workflows</h2>
      <p className="small muted">For each kind of item, choose whether one administrator's approval is enough or two different administrators must approve. With two, the first approval is recorded and the item waits; the same administrator approving twice counts once. Turning down or sending back an item clears its recorded approvals. {d.canChange ? '' : 'Only an association owner can change these settings.'}</p>
      <table className="table small"><thead><tr><th>Item</th><th>Approved by people with</th><th>Approvals needed</th><th>Last changed</th></tr></thead>
        <tbody>{d.policies.map((p: any) => <tr key={p.kind} data-testid="approval-policy" data-kind={p.kind} data-needed={p.approvalsRequired}><td>{p.label}</td><td><code>{p.permission}</code></td>
          <td>{d.canChange ? <Act path={`/v1/admin/approval-workflows/${p.kind}`} method="PUT" back={back} inline>
            <select name="approvalsRequired:n" aria-label={`Approvals needed for ${p.label}`} defaultValue={String(p.approvalsRequired)}><option value="1">One administrator</option><option value="2">Two different administrators</option></select>
            <Btn kind="line">Save</Btn></Act> : p.approvalsRequired === 2 ? 'Two different administrators' : 'One administrator'}</td>
          <td>{p.updatedAt ? `${dateParts(p.updatedAt).full} by ${p.updatedBy}` : 'Not changed'}</td></tr>)}</tbody></table></div>
    <div className="panel" data-testid="approval-waiting"><h2>Waiting for a second approval</h2>
      {d.waiting.length ? <table className="table small"><thead><tr><th>Item</th><th>Kind</th><th>Approved so far by</th><th>Since</th></tr></thead>
        <tbody>{d.waiting.map((w: any) => <tr key={`${w.kind}:${w.targetId}`}><td><a href={KIND_LINK[w.kind]}>{w.title}</a></td><td>{d.policies.find((p: any) => p.kind === w.kind)?.label}</td>
          <td>{w.approvedBy.join(', ')} ({w.approvedBy.length} of {w.needed})</td><td>{dateParts(w.since).full}</td></tr>)}</tbody></table> : <p className="muted">Nothing is waiting for a second approval.</p>}</div>
    {evq.ok ? <div className="panel" data-testid="event-approvals"><h2>Public events waiting for approval</h2>
      {evq.data.events.length ? evq.data.events.map(e => { const when = dateParts(e.startsAt, e.timeZone); return (
        <div key={e.id} className="row" data-testid="event-approval" style={{ alignItems: 'flex-start' }}><div style={{ flex: 1 }}><b>{e.title}</b>
          <div className="small muted">{e.host} · {when.full} at {when.time}{e.venue ? ` · ${e.venue}` : ''}</div>
          {e.approvedBy.length ? <div className="small">Approved by {e.approvedBy.join(', ')} ({e.approvedBy.length} of {evq.data.approvalsRequired})</div> : null}</div>
          <div className="btns">{([['approve', 'Approve'], ['return_to_draft', 'Send back to draft']] as const).map(([k, l]) =>
            <Act key={k} path={`/v1/events/${e.id}/review`} back={back} inline><input type="hidden" name="decision" value={k} /><input name="reason" aria-label={`Reason to ${l.toLowerCase()} ${e.title}`} placeholder="Reason" required minLength={3} /><Btn kind={k === 'approve' ? 'gold' : 'quiet'}>{l}</Btn></Act>)}</div>
        </div>); }) : <p className="muted">No public events are waiting for approval.</p>}</div> : null}
  </>);
}

async function ReferralActivity({ month: m }: { month?: string }) {
  const now = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(m ?? '') ? m! : now;
  const r = await api<any>(`/v1/admin/referral-activity?month=${month}`);
  if (guard(r)) return <Denied />;
  if (!r.ok) return <ApiNotice error={r} />;
  const d = r.data, T = d.totals;
  const [y, mo] = month.split('-').map(Number) as [number, number];
  const shift = (k: number) => { const x = new Date(Date.UTC(y, mo - 1 + k, 1)); return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}`; };
  const label = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, mo - 1, 1)));
  const page = (b: any) => b.slug ? <a href={`/m/${b.slug}`}>{b.name}</a> : b.name;
  const who = (x: any) => x.confidential ? <span className="muted">Confidential</span> : <>{page(x.from)} to {page(x.to)}</>;
  const day = (iso: string) => dateParts(iso).full;
  const list = (rows: any[], testid: string, stale = false) => (
    <table className="table small" data-testid={testid}><thead><tr><th>Referral</th><th>Businesses</th><th>Source</th><th>Stage</th><th>{stale ? 'Last moved' : 'Made'}</th><th>Estimated value</th></tr></thead>
      <tbody>{rows.map(x => <tr key={x.id} data-testid={`${testid}-row`}><td>{x.number}</td><td>{who(x)}</td><td>{REF_SOURCE[x.source] ?? human(x.source)}</td><td>{human(x.stage)}</td>
        <td>{day(stale ? x.stageChangedAt : x.createdAt)}</td><td>{x.estimatedValueCents == null ? 'Not given' : money(x.estimatedValueCents)}</td></tr>)}</tbody></table>);
  return (
    <div className="panel" data-testid="referral-activity"><h2>Referral activity</h2>
      <p className="small muted">Referrals between member businesses across the network, by the month they were made in Central time. Prospect names, contact details and notes stay with the two businesses. Confidential referrals are counted without business names. Estimated values are what the referring member entered.</p>
      <div className="btns" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <a className="btn btn-quiet" href={`/portal/admin?tab=referrals&month=${shift(-1)}`}>Previous month</a>
        <h3 style={{ margin: 0 }} data-testid="referral-month">{label}</h3>
        <a className="btn btn-quiet" href={`/portal/admin?tab=referrals&month=${shift(1)}`}>Next month</a>
      </div>
      <div className="grid g4" style={{ marginBottom: 16 }} data-testid="referral-totals">
        <Stat n={T.made} label="Referrals made" gold /><Stat n={T.accepted} label="Accepted by the receiver" /><Stat n={T.completed} label="Completed" />
        <Stat n={T.open} label="Still open" /><Stat n={T.declinedLostWithdrawn} label="Declined, lost or withdrawn" /><Stat n={money(T.estimatedValueCents)} label="Estimated value" />
        <Stat n={money(T.completedValueCents)} label="Estimated value of completed" /><Stat n={d.newMembersCredited.credited} label="New members credited to referrers" />
      </div>
      <div className="grid g2">
        <div><h3>By source</h3>{d.bySource.length ? d.bySource.map((s: any) => <div key={s.key} className="row small"><span>{REF_SOURCE[s.key] ?? human(s.key)}</span><b>{s.n}</b></div>) : <p className="muted">No referrals this month.</p>}</div>
        <div><h3>By stage</h3>{d.byStage.length ? d.byStage.map((s: any) => <div key={s.key} className="row small"><span>{human(s.key)}</span><b>{s.n}</b></div>) : <p className="muted">No referrals this month.</p>}</div>
        <div><h3>Sent the most</h3>{d.topReferrers.length ? d.topReferrers.map((s: any) => <div key={s.key} className="row small" data-testid="top-referrer"><span>{s.key}</span><b>{s.n}</b></div>) : <p className="muted">None this month.</p>}</div>
        <div><h3>Received the most</h3>{d.topReceivers.length ? d.topReceivers.map((s: any) => <div key={s.key} className="row small" data-testid="top-receiver"><span>{s.key}</span><b>{s.n}</b></div>) : <p className="muted">None this month.</p>}</div>
      </div>
      <h3>Referrals made in {label}</h3>
      {d.referrals.length ? list(d.referrals, 'referral-list') : <Empty title="No referrals were made this month." />}
      <h3>Open referrals not moved in {d.staleDays} days</h3>
      <p className="small muted">From any month. {T.stale} in all{T.stale > d.stale.length ? `, the oldest ${d.stale.length} shown` : ''}.</p>
      {d.stale.length ? list(d.stale, 'referral-stale', true) : <Empty title={`Every open referral has moved in the last ${d.staleDays} days.`} />}
    </div>
  );
}

async function Branding({ back }: { back: string }) {
  const r = await api<{ versions: any[] }>('/v1/ecosystem/branding/versions');
  if (guard(r)) return <Denied />;
  if (!r.ok) return <ApiNotice error={r} />;
  const live = r.data.versions.find(v => v.live);
  const Sw = ({ c }: { c: Record<string, string> }) => <span className="swatches">{(['dark', 'accent', 'light', 'ink'] as const).map(k => <span key={k} title={`${k} ${c[k]}`} style={{ background: c[k] }} />)}</span>;
  return (
    <>
      <div className="panel"><h2>Live brand</h2>
        <p>{live ? <>Version {live.version}, {live.brandName}, {human(live.preset)} <Sw c={live.colors} /></> : 'The default design: black emerald, champagne gold and ivory, with Cormorant Garamond headings.'}</p>
        {live ? <Act path="/v1/ecosystem/branding/reset" back={back}><Btn kind="quiet">Return to the default design</Btn></Act> : null}</div>
      <div className="grid g2">
        <Act path="/v1/ecosystem/branding/versions" back={back} className="panel"><h2>Save a new version</h2>
          <p className="small muted">Start from a preset and change any color. Colors are checked for readable contrast before they can be saved. Saving does not change the site until you make the version live.</p>
          <Pick label="Start from" name="preset" required options={[['ecosystem', 'THE NET (emerald and gold)'], ['spotlight', 'Spotlight Network (navy and gold)']]} />
          <div className="grid g2"><Field label="Brand name" name="brandName" /><Field label="Tagline" name="tagline" /></div>
          <div className="grid g4"><Field label="Dark" name="colors.dark" placeholder="#04140f" /><Field label="Accent" name="colors.accent" placeholder="#c9a96e" /><Field label="Light" name="colors.light" placeholder="#f6f1e7" /><Field label="Text" name="colors.ink" placeholder="#15201b" /></div>
          <div className="grid g2"><Pick label="Heading font" name="headingFont" options={[['Cormorant Garamond', 'Cormorant Garamond'], ['Inter', 'Inter'], ['Georgia', 'Georgia']]} /><Pick label="Body font" name="bodyFont" options={[['Inter', 'Inter'], ['Georgia', 'Georgia'], ['system', 'Device default']]} /></div>
          <Btn>Save version</Btn></Act>
        <div className="panel"><h2>Versions</h2>
          {r.data.versions.length ? r.data.versions.map(v => (
            <div key={v.id} className="row"><div><b>Version {v.version}</b> {v.live ? <Tag gold>Live</Tag> : null} <Sw c={v.colors} /><div className="small muted">{v.brandName} · {v.headingFont} and {v.bodyFont} · saved {dateParts(v.createdAt).long} by {v.createdBy}</div></div>
              {!v.live ? <Act path={`/v1/ecosystem/branding/versions/${v.id}/live`} back={back}><Btn kind="line">{live && v.version < live.version ? 'Roll back to this' : 'Make live'}</Btn></Act> : null}</div>
          )) : <p className="muted">No versions saved yet.</p>}
          <p className="small muted">A custom domain and branded sign-in emails need the hosted platform and are not part of this setting.</p></div>
      </div>
    </>
  );
}

async function ChaptersAdmin({ back }: { back: string }) {
  const [ch, ps, ppl] = await Promise.all([api<{ chapters: any[] }>('/v1/ecosystem/chapters'), api<{ partnerships: any[] }>('/v1/ecosystem/partnerships'), import('@/lib/portal').then(m => m.people())]);
  if (!ch.ok) return <ApiNotice error={ch} />;
  const SCOPE: [string, string][] = [['events', 'Shared events'], ['referrals', 'Cross referrals'], ['directory_listing', 'Listing in each other\'s directory'], ['spotlight', 'Spotlight features'], ['sponsors', 'Shared sponsors']];
  return (
    <>
      <div className="grid g2">
        <div className="panel"><h2>Chapters</h2>
          {ch.data.chapters.length ? ch.data.chapters.map(c => (
            <div key={c.id} className="row"><div><b>{c.name}</b> <Tag>{human(c.status)}</Tag><div className="small muted">{[c.city, c.region].filter(Boolean).join(', ')} · {c.members} businesses{c.lead ? ` · lead ${c.lead}` : ''}</div></div>
              <Act path={`/v1/ecosystem/chapters/${c.id}`} back={back}><select name="status" defaultValue={c.status} aria-label="Status">{['forming', 'active', 'paused', 'closed'].map(s => <option key={s} value={s}>{human(s)}</option>)}</select> <Btn kind="quiet">Update</Btn></Act></div>
          )) : <p className="muted">No chapters yet.</p>}</div>
        <Act path="/v1/ecosystem/chapters" back={back} className="panel"><h2>Open a chapter</h2>
          <Field label="Chapter name" name="name" required /><div className="grid g2"><Field label="City" name="city" /><Field label="Region or state" name="region" /></div>
          <Field label="When it meets" name="meets" placeholder="Second Tuesday, 7:30 AM" /><Pick label="Chapter lead" name="leadUserId" options={ppl} /><Btn>Open chapter</Btn></Act>
      </div>
      <div className="grid g2">
        <div className="panel"><h2>Partner associations</h2>
          {!ps.ok ? <ApiNotice error={ps} /> : ps.data.partnerships.length ? ps.data.partnerships.map(p => (
            <div key={p.id} className="row"><div><b>{p.partner.name}</b> <Tag gold={p.status === 'active'}>{human(p.status)}</Tag><div className="small muted">{p.incoming ? 'Proposed to us' : 'Proposed by us'} · {p.scope.map((x: string) => SCOPE.find(s => s[0] === x)?.[1] ?? x).join(', ')}</div>{p.message ? <p className="small">{p.message}</p> : null}</div>
              <div className="btns">{p.status === 'proposed' && p.incoming ? <><Act path={`/v1/ecosystem/partnerships/${p.id}`} back={back}><input type="hidden" name="action" value="accept" /><Btn>Accept</Btn></Act>
                <Act path={`/v1/ecosystem/partnerships/${p.id}`} back={back}><input type="hidden" name="action" value="decline" /><Btn kind="quiet">Decline</Btn></Act></> : null}
                {['proposed', 'active'].includes(p.status) && !(p.status === 'proposed' && p.incoming) ? <Act path={`/v1/ecosystem/partnerships/${p.id}`} back={back}><input type="hidden" name="action" value="end" /><Btn kind="quiet">{p.status === 'active' ? 'End partnership' : 'Withdraw'}</Btn></Act> : null}</div></div>
          )) : <p className="muted">No partner associations yet.</p>}</div>
        <Act path="/v1/ecosystem/partnerships" back={back} className="panel"><h2>Propose a partnership</h2>
          <p className="small muted">The other association's administrator accepts or declines. Nothing is shared until both sides agree.</p>
          <Field label="The other association's address name (slug)" name="toSlug" required />
          <div className="checks">{SCOPE.map(([k, l]) => <label key={k} className="small chk"><input type="checkbox" name="scope:a" value={k} /> {l}</label>)}</div>
          <Field label="Message" name="message" type="textarea" rows={3} /><Btn>Send proposal</Btn></Act>
      </div>
    </>
  );
}

// RR-138 (C21-0163): weekly business promotion. One week per Monday (Central time), up to 5 businesses that asked for that week and are in
// good standing, published with at least one. Every change is audited.
type PReq = { id: string; businessId: string; business: string | null; slug: string | null; weekStart: string; note: string | null; status: string; inStanding: boolean };
type PWeek = { id: string; weekStart: string; weekEnd: string; theme: string; note: string | null; status: string; featured: { businessId: string; business: string | null; slug: string | null; inStanding: boolean }[]; requests: PReq[] };
async function WeeklyPromotionAdmin() {
  const r = await api<{ thisWeek: string; max: number; weeks: PWeek[]; unscheduled: PReq[] }>('/v1/promotions/admin');
  if (guard(r)) return <Denied />;
  if (!r.ok) return <ApiNotice error={r} />;
  const back = '/portal/admin?tab=promotion';
  const lbl = (s: string) => dateParts(s + 'T12:00:00').long;
  const end = (d: string) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 6); return x.toISOString().slice(0, 10); };
  const taken = new Set(r.data.weeks.map(w => w.weekStart));
  const mondays = Array.from({ length: 12 }, (_, i) => { const x = new Date(r.data.thisWeek + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 7 * i); return x.toISOString().slice(0, 10); }).filter(d => !taken.has(d));
  const asked = (u: PReq[]) => u.length ? <ul className="small">{u.map(q => <li key={q.id}>{q.business ?? 'Business'} asked for {lbl(q.weekStart)}{q.note ? `: ${q.note}` : ''}{q.inStanding ? '' : ' (not in good standing)'}</li>)}</ul> : <p className="small muted">No requests.</p>;
  return (
    <>
      <Act path="/v1/promotions/admin/weeks" back={back} className="panel"><h2>New promotion week</h2>
        <p className="small muted">Weeks run Monday to Sunday, Central time. Members ask to be featured from Weekly Promotion; feature up to {r.data.max} businesses that asked for that week and are in good standing, then publish. Home shows the week while it runs.</p>
        <div className="grid g2"><label className="fld"><span>Week</span><select name="weekStart" required>{mondays.map(d => <option key={d} value={d}>{lbl(d)} to {lbl(end(d))}</option>)}</select></label>
          <Field label="Theme (up to 80 characters)" name="theme" required /></div>
        <Field label="Note (up to 300 characters)" name="note" type="textarea" rows={2} />
        <Btn>Create week</Btn></Act>
      {r.data.weeks.map(w => <div key={w.id} className="panel" data-testid="promo-week" data-week={w.weekStart}>
        <h2>{lbl(w.weekStart)} to {lbl(w.weekEnd)} <Tag gold={w.status === 'published'}>{w.status === 'published' ? 'Published' : 'Not published'}</Tag></h2>
        <Act path={`/v1/promotions/admin/weeks/${w.id}`} method="PUT" back={back}><div className="grid g2"><Field label="Theme" name="theme" defaultValue={w.theme} required /><Field label="Note" name="note" defaultValue={w.note ?? ''} /></div><Btn kind="line">Save theme and note</Btn></Act>
        <h3>Featured ({w.featured.length} of {r.data.max})</h3>
        {w.featured.length ? w.featured.map(f => <div key={f.businessId} className="row" data-testid="promo-featured" style={{ gap: 10, alignItems: 'center' }}><span>{f.business}{f.inStanding ? '' : ' (no longer in good standing, hidden on Home)'}</span>
          <Act path={`/v1/promotions/admin/weeks/${w.id}/remove`} back={back} inline><Hidden name="businessId" value={f.businessId} /><Btn kind="quiet">Remove</Btn></Act></div>) : <p className="small muted">No businesses featured yet.</p>}
        <h3>Asked for this week</h3>
        {w.requests.filter(q => q.status === 'requested').length ? w.requests.filter(q => q.status === 'requested').map(q => <div key={q.id} className="row" data-testid="promo-request" style={{ gap: 10, alignItems: 'center' }}>
          <span>{q.business}{q.note ? <span className="small muted"> {q.note}</span> : null}{q.inStanding ? '' : <span className="small muted"> (not in good standing)</span>}</span>
          {q.inStanding && w.featured.length < r.data.max ? <Act path={`/v1/promotions/admin/weeks/${w.id}/feature`} back={back} inline><Hidden name="businessId" value={q.businessId} /><Btn kind="line">Feature</Btn></Act> : null}</div>)
          : <p className="small muted">No open requests for this week.</p>}
        <div className="btns">{w.status === 'published'
          ? <Act path={`/v1/promotions/admin/weeks/${w.id}/unpublish`} back={back} inline><Btn kind="quiet">Unpublish</Btn></Act>
          : <Act path={`/v1/promotions/admin/weeks/${w.id}/publish`} back={back} inline><Btn>Publish</Btn></Act>}</div>
      </div>)}
      <div className="panel"><h2>Requests for weeks not created yet</h2>{asked(r.data.unscheduled)}</div>
    </>
  );
}
