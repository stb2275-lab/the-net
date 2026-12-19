import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts, monthLabel } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Flash, Tag, human } from '@/components/portal/Kit';

export default async function Interviews({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/interviews');
  if (!biz) return (<><Title>Interviews</Title><Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }}>Spotlight interviews feature member businesses.</Empty></>);
  const [iv, ft] = await Promise.all([api<{ interviews: any[] }>(`/v1/spotlight/interviews?businessId=${biz.id}`), api<{ features: any[] }>('/v1/spotlight/features?limit=12')]);
  return (
    <>
      <Title sub="Ask to be interviewed for Spotlight of the Month. Nothing is published until you give consent." steps={['Request an interview.', 'The office schedules it.', 'You approve the finished feature before it is published.']}>Interviews</Title>
      <Flash sp={sp} />
      <div className="grid g2">
        <div className="panel"><h2>Your interview requests</h2>{!iv.ok ? <ApiNotice error={iv} /> : iv.data.interviews.length ? iv.data.interviews.map(i => (
          <div key={i.id} className="row" style={{ alignItems: 'flex-start' }}><div style={{ flex: 1 }}><b>{monthLabel(i.preferredMonth)}</b> <Tag gold>{human(i.status)}</Tag>{i.consented ? <Tag>Consent given</Tag> : null}
            <div className="small muted">{i.scheduledAt ? `Scheduled ${dateParts(i.scheduledAt).long} ${dateParts(i.scheduledAt).time}` : 'Not scheduled yet'}{i.location ? ` · ${i.location}` : ''}</div><p className="small">{i.topics}</p></div>
            <div className="btns">{!i.consented && ['scheduled', 'recorded'].includes(i.status) ? <Act path={`/v1/spotlight/interviews/${i.id}`} back="/portal/interviews"><input type="hidden" name="action" value="consent" /><Btn kind="line">Give consent to publish</Btn></Act> : null}
              {['requested', 'scheduled'].includes(i.status) ? <Act path={`/v1/spotlight/interviews/${i.id}`} back="/portal/interviews"><input type="hidden" name="action" value="cancel" /><Btn kind="quiet">Cancel</Btn></Act> : null}</div></div>
        )) : <p className="muted">No requests yet.</p>}</div>
        <Act path="/v1/spotlight/interviews" back="/portal/interviews" className="panel"><h2>Request an interview</h2><input type="hidden" name="businessId" value={biz.id} />
          <Field label="Preferred month" name="preferredMonth" type="month" required /><Field label="What you would like to talk about" name="topics" type="textarea" required /><Btn>Send request</Btn></Act>
      </div>
      <div className="panel"><h2>Published Spotlights</h2>{!ft.ok ? <ApiNotice error={ft} /> : ft.data.features.length ? ft.data.features.map(f => (
        <div key={f.id} className="row"><div><b>{f.headline}</b><div className="small muted">{[monthLabel(f.month), f.business?.name].filter(Boolean).join(' · ')}</div></div>{f.videoUrl ? <a href={f.videoUrl} target="_blank" rel="noopener noreferrer">Watch</a> : null}</div>
      )) : <p className="muted">No Spotlight has been published yet.</p>}</div>
    </>
  );
}
