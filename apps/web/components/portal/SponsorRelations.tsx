// RR-192 (sponsor program plan Section 6, build list items 3 and 4): the sponsor side of the CRM on the website.
// Office: one sponsor's record with its sponsor manager, touchpoint log, feedback and introductions.
// Sponsor: who its manager is, the feedback form when this half's is open, and the introductions members accepted.
// Member: a yes or no to sponsor introductions, and each introduction the office proposes with Accept and Decline.
import { api } from '@/lib/api';
import { dateParts } from '@/lib/format';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick, Tag } from './Kit';

type Intro = { id: string; sponsor: string; member: string; purpose: string; status: string; createdAt: string; answeredAt: string | null; declineNote: string | null };
type Rel = { business: string; active: boolean; manager: { id: string; name: string } | null; touchpoints: { id: string; kind: string; happenedOn: string; note: string; by: string }[];
  feedback: { id: string; period: string; goalsMet: string; mostValue: string | null; change: string | null; by: string; submittedAt: string }[];
  introductions: Intro[]; introsThisQuarter: number; introsPerQuarter: number | null };
const KINDS: [string, string][] = [['call', 'Call'], ['meeting', 'Meeting'], ['email', 'Email'], ['event', 'At an event'], ['review', 'Review with the sponsor'], ['report', 'Report sent'], ['other', 'Other']];
const KIND = Object.fromEntries(KINDS);
const GOALS: Record<string, string> = { yes: 'Meeting our goals', partly: 'Partly meeting our goals', no: 'Not meeting our goals' };
const INTRO: Record<string, string> = { proposed: 'Waiting on the member', accepted: 'Accepted', declined: 'Declined' };
const half = (p: string) => { const [y, h] = p.split('-H'); return `${h === '1' ? 'January to June' : 'July to December'} ${y}`; };
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());

export async function SponsorRelationship({ biz, back }: { biz: string; back: string }) {
  const [r, people, cands] = await Promise.all([api<Rel>(`/v1/spotlight/sponsors/${biz}/relationship`), api<{ people: { id: string; name: string }[] }>('/v1/spotlight/sponsors/office-people'),
    api<{ businesses: { id: string; name: string }[] }>(`/v1/spotlight/sponsors/intro-candidates?sponsorBusinessId=${biz}`)]);
  if (!r.ok) return <ApiNotice error={r} />;
  const d = r.data;
  const left = d.introsPerQuarter == null ? null : Math.max(0, d.introsPerQuarter - d.introsThisQuarter);
  return (
    <section className="panel" id="relationship" data-testid="sp-rel" style={{ marginTop: 20 }}>
      <div className="row"><h2 style={{ margin: 0 }}>{d.business}</h2><Tag gold={d.active}>{d.active ? 'Active sponsor' : 'Not active now'}</Tag></div>
      <div className="grid g2" style={{ marginTop: 12, alignItems: 'start' }}>
        <div>
          <h3>Sponsor manager</h3>
          <p data-testid="sp-rel-manager">{d.manager ? d.manager.name : 'Nobody assigned yet.'}</p>
          {people.ok ? <Act path={`/v1/spotlight/sponsors/${biz}/manager`} method="PUT" back={back}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'end' }}><Pick label="Assign" name="managerId" required defaultValue={d.manager?.id} options={people.data.people.map(p => [p.id, p.name] as [string, string])} /><Btn kind="line">Save</Btn></div>
          </Act> : null}
          <h3 style={{ marginTop: 16 }}>Touchpoints</h3>
          <Act path="/v1/spotlight/sponsors/touchpoints" back={back} className="stack">
            <input type="hidden" name="businessId" value={biz} />
            <div className="grid g2"><Pick label="What happened" name="kind" required options={KINDS} /><Field label="On" name="happenedOn" type="date" required defaultValue={today()} max={today()} /></div>
            <Field label="Note" name="note" required />
            <Btn kind="line">Log touchpoint</Btn>
          </Act>
          <div data-testid="sp-touchpoints">{d.touchpoints.length ? d.touchpoints.map(p => <div key={p.id} className="row small" data-testid="sp-touchpoint" style={{ alignItems: 'flex-start' }}>
            <span><b>{KIND[p.kind] ?? p.kind}</b> · {p.note}</span><span className="muted">{dateParts(p.happenedOn + 'T12:00:00Z').long}{p.by ? ` · ${p.by}` : ''}</span></div>)
            : <p className="small muted">No touchpoints logged yet.</p>}</div>
        </div>
        <div>
          <h3>Feedback</h3>
          <p className="small muted">The sponsor fills in a short form twice a year from its own Sponsors page.</p>
          <div data-testid="sp-feedback-list">{d.feedback.length ? d.feedback.map(f => <div key={f.id} className="row small" style={{ display: 'block' }} data-testid="sp-feedback-row">
            <b>{half(f.period)}</b> <Tag>{GOALS[f.goalsMet] ?? f.goalsMet}</Tag>{f.mostValue ? <div>Most value: {f.mostValue}</div> : null}{f.change ? <div>What to change: {f.change}</div> : null}
            <div className="muted">{f.by}</div></div>) : <p className="small muted">No feedback yet.</p>}</div>
          <h3 style={{ marginTop: 16 }}>Introductions</h3>
          <p className="small" data-testid="sp-intro-quota">{d.introsPerQuarter == null ? `${d.introsThisQuarter} made this quarter. The package sets no limit.` : `${d.introsThisQuarter} of ${d.introsPerQuarter} made this quarter.`}</p>
          {d.active && left !== 0 ? (cands.ok && cands.data.businesses.length ? <Act path="/v1/spotlight/sponsors/introductions" back={back} className="stack">
            <input type="hidden" name="sponsorBusinessId" value={biz} />
            <Pick label="Member (only members who said yes to sponsor introductions)" name="memberBusinessId" required options={cands.data.businesses.map(b => [b.id, b.name] as [string, string])} />
            <Field label="Why these two should meet" name="purpose" required />
            <Btn kind="line">Propose introduction</Btn>
          </Act> : <p className="small muted">No members are open to sponsor introductions right now.</p>) : null}
          <div data-testid="sp-intro-list">{d.introductions.map(i => <div key={i.id} className="row small" style={{ alignItems: 'flex-start' }} data-testid="sp-intro-row">
            <span><b>{i.member}</b> · {i.purpose}{i.declineNote ? <div className="muted">Their note: {i.declineNote}</div> : null}</span><Tag gold={i.status === 'accepted'}>{INTRO[i.status] ?? i.status}</Tag></div>)}</div>
        </div>
      </div>
    </section>
  );
}

type Mine = { manager: string | null; active: boolean; period: string; feedbackDue: boolean; canAnswer: boolean; feedback: { period: string; goalsMet: string }[]; introductions: Intro[] };
export async function SponsorSide({ businessId, back }: { businessId: string; back: string }) {
  const r = await api<Mine>(`/v1/spotlight/sponsors/my-relationship?businessId=${businessId}`);
  if (!r.ok) return null;
  const d = r.data;
  if (!d.active && !d.manager && !d.introductions.length) return null;
  return (
    <section className="panel" data-testid="sp-mine" style={{ marginTop: 20 }}>
      <h2>Your sponsorship team</h2>
      <p data-testid="sp-mine-manager">{d.manager ? `Your sponsor manager is ${d.manager}. Reach them through the network office.` : 'The network office will name your sponsor manager.'}</p>
      {d.feedbackDue && d.canAnswer ? <Act path="/v1/spotlight/sponsors/feedback" back={back} className="stack" ok="sponsorFeedback">
        <h3>How is the sponsorship going? ({half(d.period)})</h3>
        <input type="hidden" name="businessId" value={businessId} />
        <Pick label="Is the package meeting your goals" name="goalsMet" required options={[['yes', 'Yes'], ['partly', 'Partly'], ['no', 'No']]} />
        <Field label="Which parts gave you the most value" name="mostValue" type="textarea" rows={2} />
        <Field label="What should we change" name="change" type="textarea" rows={2} />
        <Btn kind="gold">Send feedback</Btn>
      </Act> : d.feedback.length ? <p className="small muted" data-testid="sp-feedback-done">Feedback sent for {half(d.feedback[0].period)}. Thank you.</p> : null}
      <h3 id="introductions">Introductions members accepted</h3>
      {d.introductions.length ? d.introductions.map(i => <div key={i.id} className="row small" data-testid="sp-mine-intro"><span><b>{i.member}</b> · {i.purpose}</span>
        <span className="muted">{i.answeredAt ? dateParts(i.answeredAt).long : ''}</span></div>) : <p className="small muted">None yet. The office introduces you only to members who asked to hear from sponsors, and they can say no.</p>}
    </section>
  );
}

type Prefs = { open: boolean; canChange: boolean; introductions: Intro[] };
export async function MemberIntros({ businessId, back }: { businessId: string; back: string }) {
  const r = await api<Prefs>(`/v1/spotlight/sponsors/intro-prefs?businessId=${businessId}`);
  if (!r.ok) return null;
  const d = r.data;
  return (
    <section className="panel" id="introductions" data-testid="sp-intros" style={{ marginBottom: 20 }}>
      <h2>Introductions to sponsors</h2>
      <p className="small">Sponsors are companies that support THE NET. If you say yes, the network office may introduce your business to a sponsor when it looks like a good fit. You get to accept or decline each one, and a sponsor only sees the introductions you accept.</p>
      <p data-testid="sp-intros-status"><b>{d.open ? 'You are open to sponsor introductions.' : 'You are not taking sponsor introductions.'}</b></p>
      {d.canChange ? <Act path="/v1/spotlight/sponsors/intro-prefs" method="PUT" back={back}>
        <input type="hidden" name="businessId" value={businessId} /><input type="hidden" name="open:b" value={d.open ? 'false' : 'true'} />
        <Btn kind="line">{d.open ? 'Stop sponsor introductions' : 'Yes, introduce me to sponsors'}</Btn></Act> : null}
      {d.introductions.map(i => <div key={i.id} className="row" style={{ alignItems: 'flex-start' }} data-testid="sp-intro-for-you">
        <span><b>{i.sponsor}</b><div className="small">{i.purpose}</div>{i.declineNote ? <div className="small muted">Your note: {i.declineNote}</div> : null}</span>
        {i.status === 'proposed' && d.canChange ? <span style={{ display: 'grid', gap: 6 }}>
          <Act path={`/v1/spotlight/sponsors/introductions/${i.id}/answer`} back={back} inline><input type="hidden" name="decision" value="accept" /><Btn kind="gold">Accept</Btn></Act>
          <Act path={`/v1/spotlight/sponsors/introductions/${i.id}/answer`} back={back}><input type="hidden" name="decision" value="decline" />
            <div style={{ display: 'flex', gap: 6, alignItems: 'end' }}><Field label="Note (optional)" name="note" /><Btn kind="quiet">Decline</Btn></div></Act>
        </span> : <Tag gold={i.status === 'accepted'}>{INTRO[i.status] ?? i.status}</Tag>}
      </div>)}
    </section>
  );
}
