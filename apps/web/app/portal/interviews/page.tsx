import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts, monthLabel, money, plural } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Flash, Tag, human } from '@/components/portal/Kit';

export default async function Interviews({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/interviews');
  if (!biz) return (<><Title>Interviews</Title><Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }}>Spotlight interviews feature member businesses.</Empty></>);
  const [iv, ft, my] = await Promise.all([api<{ interviews: any[] }>(`/v1/spotlight/interviews?businessId=${biz.id}`), api<{ features: any[] }>('/v1/spotlight/features?limit=12'),
    api<{ features: any[]; canApprove: boolean }>(`/v1/spotlight/features/mine?businessId=${biz.id}`)]);
  const res = await api<{ features: any[] }>(`/v1/spotlight/features/results?businessId=${biz.id}`);
  const STAGE: Record<string, string> = { draft: 'Being written', pending_approval: 'Waiting for your approval', scheduled: 'Scheduled', published: 'Running now' };
  return (
    <>
      <Title sub="Ask to be interviewed for Spotlight of the Month. Nothing is published until you give consent." steps={['Request an interview.', 'The office schedules it.', 'You approve the finished feature before it is published.']}>Interviews</Title>
      <Flash sp={sp} />
      <div className="grid g2">
        <div className="panel"><h2>Your interview requests</h2>{!iv.ok ? <ApiNotice error={iv} /> : iv.data.interviews.length ? iv.data.interviews.map(i => (
          <div key={i.id} className="row" style={{ alignItems: 'flex-start' }}><div style={{ flex: 1 }}><b>{monthLabel(i.preferredMonth)}</b> <Tag gold>{human(i.status)}</Tag>{i.consented ? <Tag>Consent given</Tag> : null}
            <div className="small muted">{i.scheduledAt ? `Scheduled ${dateParts(i.scheduledAt).long} ${dateParts(i.scheduledAt).time}` : 'Not scheduled yet'}{i.location ? ` · ${i.location}` : ''}</div><p className="small">{i.topics}</p></div>
            <div className="btns">{!i.consented && i.status === 'recorded' ? <Act path={`/v1/spotlight/interviews/${i.id}`} back="/portal/interviews"><input type="hidden" name="action" value="consent" /><Btn kind="line">Give consent to publish</Btn></Act> : null}
              {['requested', 'scheduled'].includes(i.status) ? <Act path={`/v1/spotlight/interviews/${i.id}`} back="/portal/interviews"><input type="hidden" name="action" value="cancel" /><Btn kind="quiet">Cancel</Btn></Act> : null}</div></div>
        )) : <p className="muted">No requests yet.</p>}</div>
        <Act path="/v1/spotlight/interviews" back="/portal/interviews" className="panel"><h2>Request an interview</h2><input type="hidden" name="businessId" value={biz.id} />
          <Field label="Preferred month" name="preferredMonth" type="month" required /><Field label="What you would like to talk about" name="topics" type="textarea" required /><Btn>Send request</Btn></Act>
      </div>
      {my.ok && my.data.features.length ? <div className="panel" data-testid="my-spotlight"><h2>Your Spotlight before it runs</h2>
        <p className="small muted">Read the headline and story THE NET wrote about your business. It can only be scheduled after the owner of the business approves this exact wording. If THE NET changes anything, it comes back to you to approve again.</p>
        {my.data.features.map(f => (
          <div key={f.id} className="panel" data-testid="my-spotlight-item"><b>{monthLabel(f.month)}: {f.headline}</b> <Tag gold={f.status === 'scheduled' || f.status === 'published'}>{f.wordingApproved && ['draft', 'pending_approval'].includes(f.status) ? 'Approved by you, waiting for THE NET to schedule it' : STAGE[f.status] ?? human(f.status)}</Tag>
            <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{f.story}</p>
            {f.status === 'published' ? null : f.wordingApproved
              ? (my.data.canApprove ? <Act path={`/v1/spotlight/features/${f.id}/wording`} back="/portal/interviews" ok="wordingWithdrawn" inline><input type="hidden" name="revision:n" value={f.revision} /><input type="hidden" name="approve:b" value="false" /><Btn kind="quiet">Take back my approval</Btn></Act> : <p className="small muted">The owner approved this wording.</p>)
              : (my.data.canApprove ? <Act path={`/v1/spotlight/features/${f.id}/wording`} back="/portal/interviews" ok="wordingApproved" inline><input type="hidden" name="revision:n" value={f.revision} /><input type="hidden" name="approve:b" value="true" /><Btn>Approve this wording</Btn></Act> : <p className="small muted">Waiting for the owner of the business to approve this wording.</p>)}
          </div>))}
      </div> : null}
      {res.ok && res.data.features.length ? <div className="panel" data-testid="spotlight-results"><h2>Your Spotlight results</h2>
        <p className="small muted">Visits count each visitor once a day on the website. Your own team is not counted. Questions are the ones people sent from your Spotlight page. Deals won are deals you marked won in your CRM for someone who first asked through your Spotlight.</p>
        {res.data.features.map(f => (
          <div key={f.id} className="row" data-testid="spotlight-result"><div><b>{monthLabel(f.month)}: {f.headline}</b>
            <div className="small">{plural(f.results.views, 'visit')} ({f.results.views7} in the last 7 days) · {plural(f.results.questions, 'question')} · {plural(f.results.wonDeals, 'deal')} won{f.results.wonDeals ? ` worth ${money(f.results.wonValueCents)}` : ''}</div></div>
            <a href="/portal/inquiries?tab=pages">See questions</a></div>))}
      </div> : null}
      <div className="panel"><h2>Published Spotlights</h2>{!ft.ok ? <ApiNotice error={ft} /> : ft.data.features.length ? ft.data.features.map(f => (
        <div key={f.id} className="row"><div><b>{f.headline}</b><div className="small muted">{[monthLabel(f.month), f.business?.name].filter(Boolean).join(' · ')}</div></div>{f.videoUrl ? <a href={f.videoUrl} target="_blank" rel="noopener noreferrer">Watch</a> : null}</div>
      )) : <p className="muted">No Spotlight has been published yet.</p>}</div>
    </>
  );
}
