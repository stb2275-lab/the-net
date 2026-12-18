import { api } from '@/lib/api';
import { portalContext, directory, type SP } from '@/lib/portal';
import { dateParts, money } from '@/lib/format';
import { Title, MembersLine } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Flash, Tag, Tabs, human } from '@/components/portal/Kit';

const CATS = ['general', 'referrals', 'marketing', 'finance', 'operations', 'hiring', 'technology', 'legal', 'events', 'wins'];
const JOB_KINDS: [string, string][] = [['full_time', 'Full time'], ['part_time', 'Part time'], ['contract', 'Contract'], ['internship', 'Internship'], ['apprenticeship', 'Apprenticeship']];
const RES_KINDS = ['guide', 'template', 'checklist', 'video', 'tool', 'article', 'official_source'];
const RIGHTS: [string, string][] = [['member_use', 'Members may use'], ['internal_only', 'Internal use only'], ['public_domain', 'Public domain'], ['licensed', 'Licensed'], ['permission_on_file', 'Permission on file']];
// RR-167 (audit F-12): one line under the tabs saying what the open tab is for.
const TAB_LINE: Record<string, string> = {
  meetings: 'Book a one-to-one with another member to learn what each of you does.',
  quotes: 'Ask several members to price a job and compare.',
  jobs: 'Post work you need done or find work members need done.',
  discussions: 'Ask questions and talk shop with other members.',
  resources: 'Templates, guides and links members share.',
  wanted: 'Say what your business is looking for so members can offer it.',
  barter: 'Trade goods or services with another member instead of paying.',
};
const TABS: [string, string][] = [['meetings', 'One-to-ones'], ['quotes', 'Quotes'], ['jobs', 'Jobs'], ['discussions', 'Discussions'], ['resources', 'Resources'], ['wanted', 'Business Wanted'], ['barter', 'Bartering']];

export default async function Network({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams; const tab = sp.tab ?? 'meetings';
  const { biz } = await portalContext('/portal/network');
  if (!biz) return (<><Title>Business Exchange</Title><Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }}>One-to-ones, quotes, jobs and the exchange belong to member businesses.</Empty></>);
  const back = `/portal/network?tab=${tab}${sp.id ? `&id=${sp.id}` : ''}`;
  const dir = await directory(biz.id);
  return (
    <>
      <Title sub="Meet members, ask for quotes, post jobs, talk shop, share resources and trade.">Business Exchange</Title>
      <MembersLine />
      <Flash sp={sp} />
      <Tabs base="/portal/network" current={tab} tabs={TABS} />
      {TAB_LINE[tab] ? <p className="small muted" data-testid="tab-line">{TAB_LINE[tab]}</p> : null}
      {tab === 'meetings' && <Meetings bizId={biz.id} back={back} dir={dir} to={sp.to} />}
      {tab === 'quotes' && <Quotes bizId={biz.id} back={back} dir={dir} id={sp.id} to={sp.to} />}
      {tab === 'jobs' && <Jobs bizId={biz.id} back={back} />}
      {tab === 'discussions' && <Discussions back={back} id={sp.id} />}
      {tab === 'resources' && <Resources back={back} />}
      {(tab === 'wanted' || tab === 'barter') && <Exchange kind={tab} bizId={biz.id} back={back} id={sp.id} />}
    </>
  );
}

async function Meetings({ bizId, back, dir, to }: { bizId: string; back: string; dir: [string, string][]; to?: string }) {
  const r = await api<{ oneToOnes: any[] }>(`/v1/network/one-to-ones?businessId=${bizId}`);
  return (
    <div className="grid g2">
      <div className="panel"><h2>Your one-to-ones</h2>
        {!r.ok ? <ApiNotice error={r} /> : r.data.oneToOnes.length ? r.data.oneToOnes.map(o => {
          const other = o.viewer === 'requester' ? o.partner : o.requester;
          return (<div key={o.id} className="row" style={{ alignItems: 'flex-start' }}><div style={{ flex: 1 }}><b>{other.name}</b> <Tag gold>{human(o.status)}</Tag>
            <div className="small muted">{o.scheduledAt ? `Meeting ${dateParts(o.scheduledAt).long} ${dateParts(o.scheduledAt).time}` : `Proposed ${o.proposedTimes.map((x: string) => `${dateParts(x).long} ${dateParts(x).time}`).join(', ')}`}{o.location ? ` · ${o.location}` : ''}</div>
            {o.agenda ? <p className="small">{o.agenda}</p> : null}</div>
            <div className="btns">
              {o.viewer === 'partner' && o.status === 'requested' && o.proposedTimes.map((x: string) => (
                <Act key={x} path={`/v1/network/one-to-ones/${o.id}`} back={back}><input type="hidden" name="action" value="accept" /><input type="hidden" name="scheduledAt" value={x} /><Btn kind="line">Accept {dateParts(x).time}</Btn></Act>))}
              {o.viewer === 'partner' && o.status === 'requested' && <Act path={`/v1/network/one-to-ones/${o.id}`} back={back}><input type="hidden" name="action" value="decline" /><Btn kind="quiet">Decline</Btn></Act>}
              {o.status === 'accepted' && <Act path={`/v1/network/one-to-ones/${o.id}`} back={back}><input type="hidden" name="action" value="complete" /><Btn kind="line">Mark completed</Btn></Act>}
            </div></div>);
        }) : <p className="muted">No one-to-ones yet.</p>}
      </div>
      <Act path="/v1/network/one-to-ones" back={back} className="panel"><h2>Request a one-to-one</h2>
        <input type="hidden" name="businessId" value={bizId} />
        <Pick label="Member to meet" name="partnerBusinessId" options={dir} required defaultValue={to} />
        <div className="grid g3"><Field label="First time" name="proposedTimes:dt" type="datetime-local" required /><Field label="Second time" name="proposedTimes:dt" type="datetime-local" /><Field label="Third time" name="proposedTimes:dt" type="datetime-local" /></div>
        <Field label="Where" name="location" placeholder="Coffee shop, office or video link" />
        <Field label="What you want to cover" name="agenda" type="textarea" />
        <Btn>Send request</Btn>
      </Act>
    </div>
  );
}

async function Quotes({ bizId, back, dir, id, to }: { bizId: string; back: string; dir: [string, string][]; id?: string; to?: string }) {
  if (id) {
    const q = await api<{ quote: any; responses: any[] }>(`/v1/network/quotes/${id}`);
    if (!q.ok) return <ApiNotice error={q} />;
    const x = q.data.quote;
    return (<div className="panel"><h2>{x.title} <Tag gold>{human(x.status)}</Tag></h2><p className="small muted">From {x.from.name} · {dateParts(x.createdAt).long}{x.budgetCents != null ? ` · budget ${money(x.budgetCents)}` : ''}</p><p className="pre">{x.details}</p>
      <h3>Responses</h3>{q.data.responses.length ? q.data.responses.map(s => (<div key={s.id} className="row"><div><b>{s.from.name}</b> · {money(s.amountCents)} <Tag>{human(s.status)}</Tag><div className="small">{s.details}</div></div>
        {x.owner && x.status === 'open' ? <Act path={`/v1/network/quotes/${x.id}/award`} back={back}><input type="hidden" name="responseId" value={s.id} /><Btn kind="line">Award</Btn></Act> : null}</div>)) : <p className="muted">No responses yet.</p>}
      {!x.owner && x.status === 'open' ? <Act path={`/v1/network/quotes/${x.id}/responses`} back={back}><input type="hidden" name="businessId" value={bizId} />
        <div className="grid g2"><Field label="Your price in dollars" name="amountCents:c" type="number" step="0.01" min={0} required /><Field label="Valid until" name="validUntil" type="date" /></div>
        <Field label="Scope and terms" name="details" type="textarea" required /><Btn>Send quote</Btn></Act> : null}
      {x.owner && x.status === 'open' ? <Act path={`/v1/network/quotes/${x.id}/award`} back={back}><input type="hidden" name="close:b" value="true" /><Btn kind="quiet">Close without awarding</Btn></Act> : null}
    </div>);
  }
  const [mine, inc] = await Promise.all([api<{ quotes: any[] }>(`/v1/network/quotes?businessId=${bizId}&box=mine`), api<{ quotes: any[] }>(`/v1/network/quotes?businessId=${bizId}&box=incoming`)]);
  const row = (q: any) => (<div key={q.id} className="row"><div><a href={`/portal/network?tab=quotes&id=${q.id}`}><b>{q.title}</b></a> <Tag gold>{human(q.status)}</Tag>
    <div className="small muted">{q.from.name} · {q.responses} responses{q.neededBy ? ` · needed by ${q.neededBy}` : ''}{q.answered ? ' · you answered' : ''}</div></div></div>);
  return (
    <div className="grid g2">
      <div>
        <div className="panel"><h2>Requests for you</h2>{!inc.ok ? <ApiNotice error={inc} /> : inc.data.quotes.length ? inc.data.quotes.map(row) : <p className="muted">No open requests match your business.</p>}</div>
        <div className="panel"><h2>Your requests</h2>{!mine.ok ? <ApiNotice error={mine} /> : mine.data.quotes.length ? mine.data.quotes.map(row) : <p className="muted">You have not asked for a quote yet.</p>}</div>
      </div>
      <Act path="/v1/network/quotes" back={back} className="panel"><h2>Ask for a quote</h2>
        <input type="hidden" name="businessId" value={bizId} />
        <Pick label="Send to one member, or leave open to your industry" name="providerBusinessId" options={dir} defaultValue={to} />
        <Field label="What you need" name="title" required /><Field label="Details" name="details" type="textarea" required />
        <div className="grid g2"><Field label="Budget in dollars" name="budgetCents:c" type="number" step="0.01" min={0} /><Field label="Needed by" name="neededBy" type="date" /></div>
        <Btn>Ask for quotes</Btn>
      </Act>
    </div>
  );
}

async function Jobs({ bizId, back }: { bizId: string; back: string }) {
  const r = await api<{ jobs: any[] }>('/v1/network/jobs');
  return (
    <div className="grid g2">
      <div className="panel"><h2>Open jobs</h2>{!r.ok ? <ApiNotice error={r} /> : r.data.jobs.length ? r.data.jobs.map(j => (
        <div key={j.id} className="row" style={{ alignItems: 'flex-start' }}><div style={{ flex: 1 }}><b>{j.title}</b> <Tag>{human(j.kind)}</Tag><div className="small muted">{j.business.name}{j.location ? ` · ${j.location}` : ''}{j.payText ? ` · ${j.payText}` : ''}</div>
          <p className="small">{j.description}</p>{j.applyUrl ? <a className="small" href={j.applyUrl} rel="noopener noreferrer" target="_blank">Apply</a> : j.applyEmail ? <span className="small">Apply: {j.applyEmail}</span> : null}</div>
          {j.business.id === bizId ? <div className="btns">{['filled', 'closed'].map(s => <Act key={s} path={`/v1/network/jobs/${j.id}/status`} back={back}><input type="hidden" name="status" value={s} /><Btn kind="quiet">{human(s)}</Btn></Act>)}</div> : null}</div>
      )) : <p className="muted">No open jobs.</p>}</div>
      <Act path="/v1/network/jobs" back={back} className="panel"><h2>Post a job</h2>
        <input type="hidden" name="businessId" value={bizId} />
        <Field label="Title" name="title" required /><Pick label="Type" name="kind" options={JOB_KINDS} required />
        <div className="grid g2"><Field label="Location" name="location" /><Field label="Pay" name="payText" placeholder="$22 an hour" /></div>
        <Field label="Description" name="description" type="textarea" required />
        <div className="grid g2"><Field label="Apply link" name="applyUrl" type="url" placeholder="https://" /><Field label="Or apply by email" name="applyEmail" type="email" /></div>
        <Btn>Post job</Btn>
      </Act>
    </div>
  );
}

async function Discussions({ back, id }: { back: string; id?: string }) {
  if (id) {
    const d = await api<{ discussion: any; replies: any[] }>(`/v1/network/discussions/${id}`);
    if (!d.ok) return <ApiNotice error={d} />;
    return (<div className="panel"><h2>{d.data.discussion.title}</h2><p className="small muted">{d.data.discussion.author} · {human(d.data.discussion.category)} · {dateParts(d.data.discussion.createdAt).long}</p><p className="pre">{d.data.discussion.body}</p>
      {d.data.replies.map(x => <div key={x.id} className="row"><div><b className="small">{x.author}</b><div className="pre small">{x.body}</div></div><span className="small muted">{dateParts(x.createdAt).long}</span></div>)}
      {!d.data.discussion.locked ? <Act path={`/v1/network/discussions/${id}/replies`} back={back}><Field label="Your reply" name="body" type="textarea" required /><Btn>Reply</Btn></Act> : <p className="muted">This discussion is locked.</p>}</div>);
  }
  const r = await api<{ discussions: any[] }>('/v1/network/discussions');
  return (
    <div className="grid g2">
      <div className="panel"><h2>Discussions</h2>{!r.ok ? <ApiNotice error={r} /> : r.data.discussions.length ? r.data.discussions.map(d => (
        <div key={d.id} className="row"><div><a href={`/portal/network?tab=discussions&id=${d.id}`}><b>{d.title}</b></a><div className="small muted">{d.author} · {human(d.category)} · {d.replies} replies</div></div></div>
      )) : <p className="muted">No discussions yet.</p>}</div>
      <Act path="/v1/network/discussions" back={back} className="panel"><h2>Start a discussion</h2>
        <Pick label="Category" name="category" options={CATS.map(c => [c, human(c)] as [string, string])} required /><Field label="Title" name="title" required /><Field label="Message" name="body" type="textarea" required /><Btn>Post</Btn>
      </Act>
    </div>
  );
}

async function Resources({ back }: { back: string }) {
  const r = await api<{ resources: any[] }>('/v1/network/resources');
  return (
    <div className="grid g2">
      <div className="panel"><h2>Resource library</h2>{!r.ok ? <ApiNotice error={r} /> : r.data.resources.length ? r.data.resources.map(x => (
        <div key={x.id} className="row"><div><a href={x.url} target="_blank" rel="noopener noreferrer"><b>{x.title}</b></a> <Tag>{human(x.kind)}</Tag>{x.reviewDue ? <> <Tag gold>Review due</Tag></> : null}
          <div className="small muted">{x.category}{x.description ? ` · ${x.description}` : ''}</div>
          <div className="small muted">{[x.source ? `Source: ${x.source}` : '', x.owner?.name ? `Owner: ${x.owner.name}` : '', x.usageRights ? RIGHTS.find(r => r[0] === x.usageRights)?.[1] ?? '' : '',
            x.version ? `Version ${x.version}` : '', x.reviewOn ? `Review by ${dateParts(x.reviewOn + 'T12:00:00Z').long}` : ''].filter(Boolean).join(' · ')}</div>
          {x.mine ? <Act path={`/v1/network/resources/${x.id}`} method="PATCH" back={back} inline><Field label="New review date" name="reviewOn" type="date" required /><Btn kind="line">Save</Btn></Act> : null}</div></div>
      )) : <p className="muted">No resources yet.</p>}</div>
      <Act path="/v1/network/resources" back={back} className="panel"><h2>Share a resource</h2>
        <Field label="Title" name="title" required /><div className="grid g2"><Pick label="Type" name="kind" options={RES_KINDS.map(k => [k, human(k)] as [string, string])} required /><Field label="Category" name="category" required /></div>
        <Field label="Link" name="url" type="url" required placeholder="https://" /><Field label="Description" name="description" type="textarea" />
        <div className="grid g2"><Field label="Source" name="source" required /><Pick label="Usage rights" name="usageRights" options={RIGHTS} required /></div>
        <div className="grid g2"><Field label="Version" name="version" /><Field label="Review date" name="reviewOn" type="date" required /></div><Btn>Share</Btn>
      </Act>
    </div>
  );
}

async function Exchange({ kind, bizId, back, id }: { kind: 'wanted' | 'barter'; bizId: string; back: string; id?: string }) {
  if (id) {
    const p = await api<{ post: any; responses: any[] }>(`/v1/network/exchange/${id}`);
    if (!p.ok) return <ApiNotice error={p} />;
    const x = p.data.post;
    return (<div className="panel"><h2>{x.title} <Tag gold>{human(x.status)}</Tag></h2><p className="small muted">{x.business.name}{x.estimatedValueCents != null ? ` · estimated value ${money(x.estimatedValueCents)}` : ''}</p><p className="pre">{x.details}</p>
      {x.kind === 'barter' ? <div className="kv small"><b>Offering</b><span>{x.offering}</span><b>Seeking</b><span>{x.seeking}</span></div> : null}
      <h3>Responses</h3>{p.data.responses.length ? p.data.responses.map(s => (<div key={s.id} className="row"><div><b>{s.business.name}</b> <Tag>{human(s.status)}</Tag><div className="small">{s.message}</div></div>
        {x.owner && s.status === 'sent' ? <div className="btns">{['accepted', 'declined'].map(d => <Act key={d} path={`/v1/network/exchange/${x.id}/responses/${s.id}`} back={back}><input type="hidden" name="decision" value={d} /><Btn kind={d === 'accepted' ? 'line' : 'quiet'}>{d === 'accepted' ? 'Accept' : 'Decline'}</Btn></Act>)}</div> : null}</div>)) : <p className="muted">No responses yet.</p>}
      {!x.owner && x.status === 'open' ? <Act path={`/v1/network/exchange/${x.id}/responses`} back={back}><input type="hidden" name="businessId" value={bizId} /><Field label="Your response" name="message" type="textarea" required /><Btn>Respond</Btn></Act> : null}
      {x.owner && x.status === 'open' ? <Act path={`/v1/network/exchange/${x.id}/status`} back={back}><input type="hidden" name="status" value="closed" /><Btn kind="quiet">Close</Btn></Act> : null}
    </div>);
  }
  const r = await api<{ posts: any[] }>(`/v1/network/exchange?kind=${kind}`);
  return (
    <div className="grid g2">
      <div className="panel"><h2>{kind === 'wanted' ? 'Business Wanted' : 'Bartering'}</h2>
        <p className="small muted">{kind === 'wanted' ? 'Members post the work, suppliers or partners they are looking for.' : 'Trade services between members. Agree terms directly; tax treatment of barter is each business’s own responsibility.'}</p>
        {!r.ok ? <ApiNotice error={r} /> : r.data.posts.length ? r.data.posts.map(p => (
          <div key={p.id} className="row"><div><a href={`/portal/network?tab=${kind}&id=${p.id}`}><b>{p.title}</b></a> <Tag gold>{human(p.status)}</Tag><div className="small muted">{p.business.name} · {p.responses} responses</div></div></div>
        )) : <p className="muted">Nothing posted yet.</p>}</div>
      <Act path="/v1/network/exchange" back={back} className="panel"><h2>{kind === 'wanted' ? 'Post what you want' : 'Offer a trade'}</h2>
        <input type="hidden" name="businessId" value={bizId} /><input type="hidden" name="kind" value={kind} />
        <Field label="Title" name="title" required /><Field label="Details" name="details" type="textarea" required />
        {kind === 'barter' ? <div className="grid g2"><Field label="You offer" name="offering" required /><Field label="You want in return" name="seeking" required /></div> : null}
        <Field label="Estimated value in dollars" name="estimatedValueCents:c" type="number" step="0.01" min={0} /><Btn>Post</Btn>
      </Act>
    </div>
  );
}
