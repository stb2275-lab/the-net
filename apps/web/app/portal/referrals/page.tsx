import { api } from '@/lib/api';
import { portalContext, directory, type SP } from '@/lib/portal';
import { dateParts, money } from '@/lib/format';
import { Stat, Title, MembersLine } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Check, Flash, Tag, Tabs, human } from '@/components/portal/Kit';

const SOURCES = ['direct', 'directory', 'request', 'event', 'matchmaker', 'social', 'spotlight', 'storefront', 'qr', 'email_campaign', 'introduction', 'bid', 'grant', 'website', 'sponsor'];
const NEXT: Record<string, string[]> = { submitted: ['accepted'], accepted: ['contact_established'], contact_established: ['opportunity_qualified', 'lost'], opportunity_qualified: ['meeting_scheduled', 'lost'],
  meeting_scheduled: ['proposal_submitted', 'lost'], proposal_submitted: ['contract_executed', 'lost'], contract_executed: ['payment_received'], payment_received: ['completed'] };

export default async function Referrals({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams; const tab = sp.tab ?? 'received';
  const { biz } = await portalContext('/portal/referrals');
  if (!biz) return (<><Title>Referrals</Title><Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }}>Referrals are sent and received by member businesses.</Empty></>);
  const back = `/portal/referrals?tab=${tab}`;
  const [list, b3, dir] = await Promise.all([api<{ referrals: any[]; counts: any }>(`/v1/referrals?businessId=${biz.id}&box=all`), api<{ invites: any[]; goal: number; credited: number }>(`/v1/referrals/bring-three/${biz.id}`), directory(biz.id)]);
  const b3s = tab === 'three' ? await api<{ firstDays: number; finalDays: number; tasks: any[] }>(`/v1/referrals/bring-three/${biz.id}/settings`) : null;
  const refs = list.ok ? list.data.referrals : [];
  const shown = refs.filter(r => tab === 'sent' ? r.party === 'referrer' : r.party === 'receiver');
  return (
    <>
      <Title sub="Send business to another member, and see business sent to you. Contact details reach the receiver only after acceptance and only with the prospect's permission.">Referrals</Title>
      <MembersLine />
      <Flash sp={sp} />
      <div className="grid g4" style={{ marginBottom: 20 }}>
        <Stat n={list.ok ? list.data.counts.received : '—'} label="Received" gold /><Stat n={list.ok ? list.data.counts.sent : '—'} label="Sent" />
        <Stat n={list.ok ? list.data.counts.sentThatClosed : '—'} label="Sent that closed" gold /><Stat n={b3.ok ? `${b3.data.credited} of ${b3.data.goal}` : '—'} label="Bring Three credited" />
      </div>
      <Tabs base="/portal/referrals" current={tab} tabs={[['received', 'Received'], ['sent', 'Sent'], ['new', 'Send a referral'], ['three', 'Bring Three']]} />
      {!list.ok ? <ApiNotice error={list} /> : null}
      {(tab === 'received' || tab === 'sent') && (
        <div className="panel">
          {shown.length ? shown.map(r => (
            <div key={r.id} className="row" style={{ alignItems: 'flex-start' }}>
              <div style={{ flex: 1 }}>
                <b>{r.prospectLabel}</b> <Tag gold>{human(r.stage)}</Tag>
                <div className="small muted">{r.number} · {tab === 'sent' ? `to ${r.to.name}` : `from ${r.from.name}`} · {dateParts(r.createdAt).long}{r.estimatedValueCents != null ? ` · estimate ${money(r.estimatedValueCents)}` : ''}</div>
                <p className="small" style={{ margin: '6px 0' }}>{r.summary}</p>
                {r.prospectContact ? <p className="small"><b>Contact:</b> {r.prospectContact}</p> : null}
                {r.declineReason ? <p className="small muted">Declined: {r.declineReason}</p> : null}
              </div>
              <div className="btns">
                {r.party === 'receiver' && (NEXT[r.stage] ?? []).map(s => (
                  <Act key={s} path={`/v1/referrals/${r.id}/stage`} back={back}><input type="hidden" name="stage" value={s} /><Btn kind={s === 'lost' ? 'quiet' : 'line'}>{human(s)}</Btn></Act>
                ))}
                {r.party === 'receiver' && r.stage === 'submitted' && (
                  <Act path={`/v1/referrals/${r.id}/stage`} back={back}><input type="hidden" name="stage" value="declined" /><input name="declineReason" placeholder="Reason for declining" required aria-label="Reason for declining" /><Btn kind="quiet">Decline</Btn></Act>
                )}
                {r.party === 'referrer' && !['completed', 'declined', 'lost', 'withdrawn'].includes(r.stage) && (
                  <Act path={`/v1/referrals/${r.id}/stage`} back={back}><input type="hidden" name="stage" value="withdrawn" /><Btn kind="quiet">Withdraw</Btn></Act>
                )}
              </div>
            </div>
          )) : <p className="muted">{tab === 'sent' ? 'You have not sent a referral yet.' : 'No referrals received yet.'}</p>}
        </div>
      )}
      {tab === 'new' && (
        <Act path="/v1/referrals" back="/portal/referrals?tab=sent" className="panel" bools={['prospectPermission', 'confidential']}>
          <h2>Send a referral</h2>
          <input type="hidden" name="fromBusinessId" value={biz.id} />
          <div className="grid g2">
            <Pick label="Member business receiving it" name="toBusinessId" options={dir} required defaultValue={sp.to} />
            <Field label="Prospect (name or company)" name="prospectLabel" required />
          </div>
          <Field label="What they need" name="summary" type="textarea" required />
          <div className="grid g3">
            <Field label="Service requested" name="requestedService" />
            <Field label="Estimated value in dollars" name="estimatedValueCents:c" type="number" step="0.01" min={0} />
            <Field label="Follow up on" name="followUpDate" type="date" />
          </div>
          <div className="grid g2">
            <Pick label="How the lead came to you" name="source" options={SOURCES.map(s => [s, human(s)] as [string, string])} required defaultValue="direct" />
            <Field label="Prospect contact details" name="prospectContact" placeholder="Phone or email" />
          </div>
          <Check name="prospectPermission:b" label="The prospect gave permission to share their contact details" />
          <Field label="How permission was given" name="permissionNote" />
          <Check name="confidential:b" label="Keep this referral confidential" />
          <Btn>Send referral</Btn>
        </Act>
      )}
      {tab === 'three' && (
        <div className="grid g2">
          <div className="panel">
            <h2>Your Bring Three list</h2><p className="small" data-testid="bring-three-what">Invite three businesses you know to join THE NET. You get credit when they are approved.</p>
            <p className="small muted">Credit comes only from the membership records when an invited business joins. You record interest by hand.</p>
            {!b3.ok ? <ApiNotice error={b3} /> : b3.data.invites.length ? b3.data.invites.map(i => (
              <div key={i.id} className="row"><div><b>{i.businessName}</b> <Tag gold={i.credited}>{i.credited ? 'Credited' : human(i.status)}</Tag>
                <div className="small muted">{[i.contactName, i.contactEmail, i.contactPhone].filter(Boolean).join(' · ')}{i.nextStep ? ` · next: ${i.nextStep}` : ''}</div></div>
                <div className="small">{i.optedOutAt ? 'Asked not to be contacted. Follow-ups stopped.' : i.repliedAt ? 'Replied. Follow-ups stopped.' : i.pausedAt ? 'Follow-ups paused.' : i.sentAt && ['invited', 'delivered', 'interested'].includes(i.status) ? 'Follow-up tasks are on.' : null}</div>
                <div className="btns">{(i.status === 'draft' ? ['invited', 'interested', 'declined'] : ['interested', 'declined']).map(s => <Act key={s} path={`/v1/referrals/bring-three/${biz.id}/${i.id}/status`} back={back}><input type="hidden" name="status" value={s} /><Btn kind="quiet">{s === 'invited' ? 'Mark invited' : human(s)}</Btn></Act>)}
                  {i.sentAt && !i.optedOutAt && ['invited', 'delivered', 'interested'].includes(i.status) ? <>
                    {!i.repliedAt ? <Act path={`/v1/referrals/bring-three/${biz.id}/${i.id}/followup`} back={back}><input type="hidden" name="action" value="replied" /><Btn kind="line">They replied</Btn></Act> : null}
                    <Act path={`/v1/referrals/bring-three/${biz.id}/${i.id}/followup`} back={back}><input type="hidden" name="action" value="opted_out" /><Btn kind="quiet">Asked not to be contacted</Btn></Act>
                    {!i.repliedAt ? <Act path={`/v1/referrals/bring-three/${biz.id}/${i.id}/followup`} back={back}><input type="hidden" name="action" value={i.pausedAt ? 'resume' : 'pause'} /><Btn kind="quiet">{i.pausedAt ? 'Resume follow-ups' : 'Pause follow-ups'}</Btn></Act> : null}</> : null}</div></div>
            )) : <p className="muted">No invitations yet.</p>}
          </div>
          <div>
          {b3s && b3s.ok ? <div className="panel"><h2>Follow-up tasks</h2>
            <p className="small muted">After you mark an invitation as invited, a follow-up task appears in your CRM after the first wait and a final task after the second. They stop when the business replies, declines, asks not to be contacted, applies or the invitation expires, or when you pause them. Nothing is sent to the business for you.</p>
            <Act path={`/v1/referrals/bring-three/${biz.id}/settings`} method="PUT" back={back}><div className="grid g2"><Field label="First follow-up after (days)" name="firstDays:n" type="number" min={1} max={30} defaultValue={b3s.data.firstDays} required /><Field label="Final follow-up after (days)" name="finalDays:n" type="number" min={2} max={60} defaultValue={b3s.data.finalDays} required /></div><Btn kind="line">Save timing</Btn></Act>
            {b3s.data.tasks.length ? <div className="small stack">{b3s.data.tasks.slice(0, 12).map(k => <div key={k.id}>{k.title} · {k.status === "open" ? "open" : k.status === "done" ? "done" : "cancelled"}</div>)}</div> : <p className="small muted">No follow-up tasks yet.</p>}
            <p className="small"><a href="/portal/crm">Open your CRM tasks</a></p></div> : null}
          <Act path={`/v1/referrals/bring-three/${biz.id}`} back={back} className="panel">
            <h2>Invite a business</h2>
            <Field label="Business name" name="businessName" required />
            <div className="grid g2"><Field label="Contact name" name="contactName" /><Field label="Contact email" name="contactEmail" type="email" /></div>
            <div className="grid g2"><Field label="Contact phone" name="contactPhone" /><Pick label="Preferred channel" name="preferredChannel" options={[['email', 'Email'], ['sms', 'Text'], ['in_person', 'In person'], ['phone', 'Phone']]} /></div>
            <Field label="How you know them" name="relationship" />
            <Field label="Next step" name="nextStep" />
            <Btn>Add to my list</Btn>
          </Act>
          </div>
        </div>
      )}
    </>
  );
}
