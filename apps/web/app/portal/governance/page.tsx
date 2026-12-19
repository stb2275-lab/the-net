import { api } from '@/lib/api';
import { portalContext, people, type SP } from '@/lib/portal';
import { dateParts, money } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Check, Flash, Tag, Tabs, human } from '@/components/portal/Kit';
import { perms } from '@/lib/perms';

const TABS: [string, string][] = [['board', 'Board portal'], ['committees', 'Committees'], ['recognition', 'Recognition awards'], ['credentials', 'Credentials'], ['policy', 'Government affairs'], ['groupbuy', 'Group buying'], ['ads', 'Advertising']];
const SLOTS: [string, string][] = [['home', 'Home page'], ['feed', 'Member feed'], ['events', 'Events'], ['directory_footer', 'Directory footer'], ['newsletter', 'Newsletter'],
  ['spotlight', 'Spotlight pages'], ['communities', 'Industry community pages'], ['products', 'Products and services page']];

export default async function Governance({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/governance');
  const tab = sp.tab ?? 'board';
  const back = `/portal/governance?tab=${tab}`;
  return (
    <>
      <Title sub="How the association is run: the board, committees, recognition, verified credentials, government affairs, group purchasing and advertising.">Governance</Title>
      <Flash sp={sp} />
      <Tabs base="/portal/governance" current={tab} tabs={TABS} />
      {tab === 'board' && <Board back={back} />}
      {tab === 'committees' && <Committees back={back} id={sp.id} />}
      {tab === 'recognition' && <Recognition back={back} />}
      {tab === 'credentials' && <Credentials back={back} bizId={biz?.id ?? null} />}
      {tab === 'policy' && <Policy back={back} />}
      {tab === 'groupbuy' && <GroupBuy back={back} bizId={biz?.id ?? null} />}
      {tab === 'ads' && <Ads back={back} bizId={biz?.id ?? null} bizName={biz?.name ?? ''} month={sp.month} report={sp.report} />}
    </>
  );
}

async function Board({ back }: { back: string }) {
  const r = await api<any>('/v1/governance/board');
  if (!r.ok) return r.status === 403 ? <Empty title="Board members only">The board portal opens for directors and the board secretary.</Empty> : <ApiNotice error={r} />;
  const { seats, meetings, motions } = r.data;
  const ppl = await people();
  return (
    <>
      <div className="grid g2">
        <div className="panel"><h2>Directors</h2>{seats.length ? seats.map((s: any) => <div key={s.userId} className="row"><div><b>{s.name}</b> <Tag gold>{s.title}</Tag><div className="small muted">{s.termStart ?? ''}{s.termEnd ? ` to ${s.termEnd}` : ''}</div></div>{s.active ? null : <Tag>Former</Tag>}</div>) : <p className="muted">No seats recorded.</p>}</div>
        <Act path="/v1/governance/board/meetings" back={back} className="panel"><h2>Schedule a meeting</h2>
          <Field label="Title" name="title" required /><div className="grid g2"><Field label="Date and time, Central" name="meetsAt:dt" type="datetime-local" required /><Field label="Location or call link" name="location" /></div>
          <Field label="Agenda" name="agenda" type="textarea" rows={4} required /><Field label="Board packet links, separated by commas" name="packetUrls:a" placeholder="https://" /><Btn>Schedule</Btn></Act>
      </div>
      <div className="panel"><h2>Meetings</h2>{meetings.length ? meetings.map((m: any) => (
        <details key={m.id} className="row" style={{ display: 'block' }}><summary><b>{m.title}</b> <span className="small muted">{dateParts(m.meetsAt).long}{m.location ? ` · ${m.location}` : ''}</span> {m.minutesApprovedAt ? <Tag gold>Minutes approved</Tag> : null}</summary>
          <div className="pre small" style={{ margin: '10px 0' }}>{m.agenda}</div>{(m.packetUrls ?? []).map((u: string) => <a key={u} className="small" href={u} target="_blank" rel="noopener noreferrer">{u} </a>)}
          <Act path={`/v1/governance/board/meetings/${m.id}`} method="PATCH" back={back} bools={['approveMinutes']}><Field label="Minutes" name="minutes" type="textarea" rows={5} defaultValue={m.minutes ?? ''} /><Check label="Approve these minutes" name="approveMinutes:b" /><Btn kind="line">Save minutes</Btn></Act>
        </details>)) : <p className="muted">No meetings yet.</p>}</div>
      <div className="grid g2">
        <div className="panel"><h2>Motions</h2>{motions.length ? motions.map((m: any) => (
          <div key={m.id} className="row" style={{ display: 'block' }}>
            <div><b>{m.text}</b></div>
            <div className="small muted">{m.method === 'secret' ? 'Secret ballot' : 'Roll call'} · {m.majority === 'two_thirds' ? 'two thirds' : 'simple majority'} · quorum {m.quorum} of {m.eligible} · {human(m.status)}{m.result ? ` · ${human(m.result)}` : ''}{m.certifiedAt ? ' · certified' : ''}</div>
            {m.tally ? <div className="small">Yes {m.tally.yes} · No {m.tally.no} · Abstain {m.tally.abstain} · Recused {m.tally.recused} · Voted {m.tally.participated}</div> : null}
            {m.roll ? <div className="small muted">{m.roll.map((v: any) => `${v.display_name}: ${v.choice}`).join(' · ')}</div> : null}
            <div className="btns">
              {m.status === 'draft' ? <Act path={`/v1/governance/board/motions/${m.id}/open`} back={back}><Btn kind="line">Open voting</Btn></Act> : null}
              {m.status === 'open' && m.canVote && !m.myStatus ? ['yes', 'no', 'abstain', 'recuse'].map(c => <Act key={c} path={`/v1/governance/board/motions/${m.id}/vote`} back={back}><input type="hidden" name="choice" value={c} /><Btn kind={c === 'yes' ? 'gold' : 'quiet'}>{human(c)}</Btn></Act>) : null}
              {m.myStatus ? <Tag>You {m.myStatus === 'recused' ? 'recused' : 'voted'}</Tag> : null}
              {m.status === 'open' ? <Act path={`/v1/governance/board/motions/${m.id}/close`} back={back}><Btn kind="quiet">Close voting</Btn></Act> : null}
              {m.status === 'closed' && !m.certifiedAt ? <Act path={`/v1/governance/board/motions/${m.id}/certify`} back={back}><Btn kind="line">Certify result</Btn></Act> : null}
            </div></div>)) : <p className="muted">No motions yet.</p>}</div>
        <Act path="/v1/governance/board/motions" back={back} className="panel"><h2>New motion</h2>
          <Field label="Motion text" name="text" type="textarea" rows={3} required />
          <div className="grid g3"><Pick label="Vote method" name="method" options={[['secret', 'Secret ballot'], ['roll_call', 'Roll call']]} required /><Pick label="Majority" name="majority" options={[['simple', 'Simple'], ['two_thirds', 'Two thirds']]} required /><Field label="Quorum" name="quorum:n" type="number" min={1} required /></div>
          <div className="grid g2"><Pick label="Meeting" name="meetingId" options={meetings.map((m: any) => [m.id, m.title] as [string, string])} /><Field label="Voting closes, Central" name="closesAt:dt" type="datetime-local" /></div>
          <p className="small muted">Every active director may vote. Secret ballots record who took part, never how anyone voted.</p><Btn>Create motion</Btn></Act>
      </div>
      <Act path="/v1/governance/board/seats/{userId}" method="PUT" back={back} className="panel" bools={['active']}><h2>Seat or update a director</h2>
        <div className="grid g2"><Pick label="Member" name="userId" options={ppl} required /><Field label="Title" name="title" defaultValue="Director" required /></div>
        <div className="grid g3"><Field label="Term starts" name="termStart" type="date" /><Field label="Term ends" name="termEnd" type="date" /><Check label="Active seat" name="active:b" checked /></div><Btn kind="line">Save seat</Btn></Act>
    </>
  );
}

async function Committees({ back, id }: { back: string; id?: string }) {
  const can = (await perms('committees.manage'))['committees.manage'];
  const r = await api<{ committees: any[] }>('/v1/governance/committees');
  if (!r.ok) return <ApiNotice error={r} />;
  const ppl = await people();
  const c = id ? r.data.committees.find(x => x.id === id) : null;
  if (c) {
    const rec = await api<{ records: any[] }>(`/v1/governance/committees/${c.id}/records`);
    const here = `${back}&id=${c.id}`;
    return (
      <div className="grid g2">
        <div className="panel"><h2>{c.name}</h2><p className="small">{c.charter}</p>{!rec.ok ? <ApiNotice error={rec} /> : rec.data.records.length ? rec.data.records.map(x => (
          <details key={x.id} className="row" style={{ display: 'block' }}><summary><b>{x.title}</b> <Tag>{human(x.kind)}</Tag> <span className="small muted">{x.author}{x.meetsOn ? ` · ${String(x.meetsOn).slice(0, 10)}` : ''}</span></summary><div className="pre small">{x.body}</div></details>))
          : <p className="muted">No records yet.</p>}<p className="small"><a href={back}>All committees</a></p></div>
        <div>
          <Act path={`/v1/governance/committees/${c.id}/records`} back={here} className="panel"><h2>Add a record</h2><div className="grid g2"><Pick label="Type" name="kind" options={['agenda', 'minutes', 'report', 'decision'].map(k => [k, human(k)] as [string, string])} required /><Field label="Meeting date" name="meetsOn" type="date" /></div>
            <Field label="Title" name="title" required /><Field label="Text" name="body" type="textarea" rows={6} required /><Btn>Save record</Btn></Act>
          <Act path={`/v1/governance/committees/${c.id}/members/{userId}`} method="PUT" back={here} className="panel"><h2>Membership</h2><Pick label="Member" name="userId" options={ppl} required />
            <Pick label="Role" name="role" options={[['member', 'Member'], ['chair', 'Chair'], ['remove', 'Remove from committee']]} required /><Btn kind="line">Save</Btn></Act>
        </div>
      </div>);
  }
  return (
    <div className="grid g2">
      <div>{r.data.committees.length ? r.data.committees.map(c => (
        <div key={c.id} className="panel"><h3>{c.name} {c.mine ? <Tag gold>You serve</Tag> : null}</h3><p className="small">{c.charter}</p>
          <div className="small muted">{c.members.map((m: any) => `${m.name}${m.role === 'chair' ? ' (chair)' : ''}`).join(' · ') || 'No members yet'}</div>
          <a className="small" href={`/portal/governance?tab=committees&id=${c.id}`}>Records</a></div>)) : <div className="panel"><p className="muted">No committees yet.</p></div>}</div>
      {can ? <Act path="/v1/governance/committees" back={back} className="panel"><h2>Form a committee</h2><Field label="Name" name="name" required /><Field label="Charter" name="charter" type="textarea" rows={4} required />
        <Pick label="Chair" name="chairUserId" options={ppl} /><Btn>Create committee</Btn></Act> : null}
    </div>
  );
}

async function Recognition({ back }: { back: string }) {
  const can = (await perms('awards.manage'))['awards.manage'];
  const r = await api<{ categories: string[]; awards: any[] }>('/v1/governance/awards');
  if (!r.ok) return <ApiNotice error={r} />;
  const ppl = await people();
  return (
    <div className="grid g2">
      <div>{r.data.awards.length ? r.data.awards.map(a => (
        <div key={a.id} className="panel"><h3>{a.title} <Tag gold>{a.category}</Tag></h3><div className="small muted">{a.period} · {human(a.status)}{a.nominationsClose ? ` · nominations close ${a.nominationsClose}` : ''}{a.nominations != null ? ` · ${a.nominations} nominations` : ''}</div>
          <p className="small">{a.criteria}</p>
          {a.honoree ? <p><b>Honoree: {a.honoree}</b></p> : null}
          {a.needsMyConsent ? <div className="btns"><Act path={`/v1/governance/awards/${a.id}/consent`} back={back}><input type="hidden" name="public:b" value="true" /><Btn>Announce my award publicly</Btn></Act><Act path={`/v1/governance/awards/${a.id}/consent`} back={back} bools={['public']}><Btn kind="quiet">Keep it private</Btn></Act></div> : null}
          {a.status === 'nominations' ? <Act path={`/v1/governance/awards/${a.id}/nominate`} back={back}><Pick label="Nominate a member" name="nomineeUserId" options={ppl} required /><Field label="Why they deserve it" name="reason" type="textarea" rows={3} required /><Btn kind="line">Nominate</Btn></Act> : null}
          {!a.conflicted ? <Act path={`/v1/governance/awards/${a.id}/conflict`} back={back}><input name="note" placeholder="Conflict of interest note" aria-label="Conflict note" /><Btn kind="quiet">Declare a conflict</Btn></Act> : <Tag>Conflict declared</Tag>}
          {a.nominations != null ? <div className="btns">{a.status === 'nominations' ? <Act path={`/v1/governance/awards/${a.id}/status`} back={back}><input type="hidden" name="status" value="review" /><Btn kind="line">Close nominations and review</Btn></Act> : null}
            {a.status === 'review' ? <Act path={`/v1/governance/awards/${a.id}/decide`} back={back}><Pick label="Honoree" name="honoreeUserId" options={ppl} required /><Field label="Reason for the decision" name="reason" required /><Btn>Record decision</Btn></Act> : null}</div> : null}
        </div>)) : <div className="panel"><p className="muted">No awards open.</p></div>}</div>
      {can ? <Act path="/v1/governance/awards" back={back} className="panel"><h2>Open an award</h2><Pick label="Category" name="category" options={r.data.categories} required /><Field label="Title" name="title" required />
        <Field label="Criteria" name="criteria" type="textarea" rows={3} required /><div className="grid g2"><Field label="Period" name="period" placeholder="2027" required /><Field label="Nominations close" name="nominationsClose" type="date" /></div>
        <p className="small muted">Nominators, the nominee and anyone with a declared conflict cannot decide. Honorees choose whether the award is announced.</p><Btn>Open award</Btn></Act> : null}
    </div>
  );
}

async function Credentials({ back, bizId }: { back: string; bizId: string | null }) {
  const [mine, queue] = await Promise.all([bizId ? api<{ kinds: string[]; credentials: any[] }>(`/v1/governance/credentials?businessId=${bizId}`) : null, api<{ credentials: any[] }>('/v1/governance/credentials?queue=true')]);
  const list = (rows: any[], review: boolean) => rows.map(c => (
    <div key={c.id} className="row" style={{ display: 'block' }}><div><b>{c.kind}</b> <Tag gold={c.status === 'verified'}>{human(c.status)}</Tag>{c.expired ? <Tag>Expired</Tag> : null}</div>
      <div className="small muted">{c.business} · {c.issuer}{c.numberLast4 ? ` · ending ${c.numberLast4}` : ''}{c.expiresOn ? ` · expires ${c.expiresOn}` : ''}{c.reviewNote ? ` · ${c.reviewNote}` : ''}</div>
      {c.verifyUrl ? <a className="small" href={c.verifyUrl} target="_blank" rel="noopener noreferrer">Issuer lookup</a> : null}
      {review ? <div className="btns"><Act path={`/v1/governance/credentials/${c.id}/review`} back={back}><input type="hidden" name="decision" value="verified" /><input name="note" required placeholder="How it was checked" aria-label="Verification note" /><Btn>Verify</Btn></Act>
        <Act path={`/v1/governance/credentials/${c.id}/review`} back={back}><input type="hidden" name="decision" value="rejected" /><input name="note" required placeholder="Reason" aria-label="Rejection reason" /><Btn kind="quiet">Reject</Btn></Act></div>
        : c.status === 'submitted' || c.status === 'verified' ? <Act path={`/v1/governance/credentials/${c.id}/withdraw`} back={back}><Btn kind="quiet">Withdraw</Btn></Act> : null}
    </div>));
  return (
    <>
      <div className="grid g2">
        <div className="panel"><h2>Your credentials</h2>{!mine ? <p className="muted">Add your business first.</p> : !mine.ok ? <ApiNotice error={mine} /> : mine.data.credentials.length ? list(mine.data.credentials, false) : <p className="muted">None on file.</p>}</div>
        {bizId && mine?.ok ? <Act path="/v1/governance/credentials" back={back} className="panel" bools={['showOnProfile']}><h2>Submit a credential</h2><input type="hidden" name="businessId" value={bizId} />
          <div className="grid g2"><Pick label="Type" name="kind" options={mine.data.kinds} required /><Field label="Issuer" name="issuer" required /></div>
          <div className="grid g2"><Field label="License or policy number" name="number" /><Field label="Expires on" name="expiresOn" type="date" /></div>
          <Field label="Issuer verification link" name="verifyUrl" type="url" placeholder="https://" /><Check label="Show the verified badge on my public page" name="showOnProfile:b" checked />
          <p className="small muted">The full number is encrypted. Only the last four digits are shown, and a different person verifies it.</p><Btn>Submit for verification</Btn></Act> : null}
      </div>
      {queue.ok ? <div className="panel"><h2>Verification queue</h2>{queue.data.credentials.length ? list(queue.data.credentials, true) : <p className="muted">Nothing waiting.</p>}</div> : null}
    </>
  );
}

async function Policy({ back }: { back: string }) {
  const can = (await perms('policy.manage'))['policy.manage'];
  const r = await api<{ stages: string[]; following: string[]; items: any[] }>('/v1/governance/policy');
  if (!r.ok) return <ApiNotice error={r} />;
  return (
    <div className="grid g2">
      <div>
        <Act path="/v1/governance/policy/follow" method="PUT" back={back} className="panel"><h2>Topics I follow</h2><Field label="Topics, separated by commas" name="topics:a" defaultValue={r.data.following.join(', ')} /><Btn kind="line">Save</Btn></Act>
        {r.data.items.length ? r.data.items.map(p => (
          <div key={p.id} className="panel"><h3>{p.ident} {p.title} <Tag gold>{p.stage}</Tag></h3><div className="small muted">{p.jurisdiction} · checked {dateParts(p.checkedAt).long}{p.meetingOn ? ` · meeting ${p.meetingOn}` : ''}{p.commentClosesOn ? ` · comments close ${p.commentClosesOn}` : ''}</div>
            <p className="small">{p.summary}</p><a className="small" href={p.officialUrl} target="_blank" rel="noopener noreferrer">Official record</a> {p.topics.map((x: string) => <Tag key={x}>{x}</Tag>)}
            {p.position ? <div className="small" style={{ marginTop: 8 }}><b>Association position{p.positionStatus !== 'approved' ? ' (draft, not published)' : ''}:</b> {p.position}</div> : null}
            {p.canApprovePosition ? <Act path={`/v1/governance/policy/${p.id}/approve-position`} back={back}><Btn kind="line">Approve position</Btn></Act>
              : p.positionWrittenByMe ? <p className="small muted" data-testid="position-needs-second">You wrote this position, so another administrator has to approve it.</p> : null}
          </div>)) : <div className="panel"><p className="muted">No items tracked yet.</p></div>}
      </div>
      {can ? <Act path="/v1/governance/policy" back={back} className="panel"><h2>Track a bill, rule or hearing</h2>
        <div className="grid g2"><Field label="Jurisdiction" name="jurisdiction" placeholder="Texas Legislature" required /><Field label="Bill or docket number" name="ident" required /></div>
        <Field label="Title" name="title" required /><div className="grid g2"><Pick label="Stage" name="stage" options={r.data.stages} required /><Field label="Official link" name="officialUrl" type="url" placeholder="https://" required /></div>
        <Field label="Plain summary" name="summary" type="textarea" rows={3} required /><Field label="Topics, separated by commas" name="topics:a" />
        <div className="grid g2"><Field label="Meeting or hearing date" name="meetingOn" type="date" /><Field label="Public comments close" name="commentClosesOn" type="date" /></div>
        <Field label="Proposed association position" name="position" type="textarea" rows={3} /><p className="small muted">A position stays private until a second administrator approves it.</p><Btn>Add item</Btn></Act> : null}
    </div>
  );
}

async function GroupBuy({ back, bizId }: { back: string; bizId: string | null }) {
  const can = (await perms('groupbuy.manage'))['groupbuy.manage'];
  const r = await api<{ groupBuys: any[] }>(`/v1/governance/group-buys${bizId ? `?businessId=${bizId}` : ''}`);
  if (!r.ok) return <ApiNotice error={r} />;
  return (
    <div className="grid g2">
      <div>{r.data.groupBuys.length ? r.data.groupBuys.map(g => {
        const fin = g.offers.find((o: any) => o.id === g.finalOfferId);
        return (
          <div key={g.id} className="panel"><h3>{g.title} <Tag gold>{human(g.status)}</Tag></h3><div className="small muted">{g.item} · per {g.unit}{g.interestClosesOn ? ` · interest closes ${g.interestClosesOn}` : ''}{g.publishedTotal != null ? ` · ${g.publishedTotal} ${g.unit} committed` : ''}{g.currentTotal != null ? ` · live total ${g.currentTotal}` : ''}</div>
            {g.details ? <p className="small">{g.details}</p> : null}
            {g.offers.map((o: any) => <div key={o.id} className="row small"><span>{o.supplier}: {money(o.unitPriceCents)} per {g.unit}, minimum {o.minQty} · {o.deliveryTerms}</span>{g.currentTotal != null && !g.finalOfferId ? <Act path={`/v1/governance/group-buys/${g.id}/final`} back={back}><input type="hidden" name="offerId" value={o.id} /><Btn kind="quiet">Choose</Btn></Act> : o.id === g.finalOfferId ? <Tag gold>Final</Tag> : null}</div>)}
            {bizId && g.status === 'open' ? <Act path={`/v1/governance/group-buys/${g.id}/interest`} method="PUT" back={back}><input type="hidden" name="businessId" value={bizId} /><div className="grid g2"><Field label={`Quantity in ${g.unit}`} name="qty:n" type="number" min={0} defaultValue={g.mine?.qty ?? ''} required /><Field label="Note" name="note" defaultValue={g.mine?.note ?? ''} /></div><Btn kind="line">Save my interest</Btn></Act> : null}
            {bizId && fin && g.mine && g.mine.accepted_final == null ? <div className="btns"><Act path={`/v1/governance/group-buys/${g.id}/accept`} back={back}><input type="hidden" name="businessId" value={bizId} /><input type="hidden" name="accept:b" value="true" /><Btn>Accept the final price</Btn></Act><Act path={`/v1/governance/group-buys/${g.id}/accept`} back={back} bools={['accept']}><input type="hidden" name="businessId" value={bizId} /><Btn kind="quiet">Decline</Btn></Act></div> : null}
            {g.currentTotal != null ? <div className="btns"><Act path={`/v1/governance/group-buys/${g.id}/publish-total`} back={back}><Btn kind="quiet">Publish the committed total</Btn></Act><Act path={`/v1/governance/group-buys/${g.id}/close`} back={back}><Btn kind="quiet">Close</Btn></Act></div> : null}
            {g.currentTotal != null && !g.finalOfferId ? <Act path={`/v1/governance/group-buys/${g.id}/offers`} back={back}><div className="grid g3"><Field label="Supplier" name="supplier" required /><Field label="Unit price in dollars" name="unitPriceCents:c" type="number" step="0.01" min={0.01} required /><Field label="Minimum quantity" name="minQty:n" type="number" min={1} /></div><Field label="Delivery terms" name="deliveryTerms" required /><Btn kind="line">Record supplier offer</Btn></Act> : null}
          </div>);
      }) : <div className="panel"><p className="muted">No group purchases yet.</p></div>}</div>
      {can ? <Act path="/v1/governance/group-buys" back={back} className="panel"><h2>Start a group purchase</h2><Field label="Title" name="title" required /><div className="grid g2"><Field label="Item" name="item" required /><Field label="Unit" name="unit" placeholder="case" required /></div>
        <Field label="Details" name="details" type="textarea" rows={3} /><Field label="Interest closes on" name="interestClosesOn" type="date" />
        <p className="small muted">Each member’s quantity stays private. If the total misses the supplier minimum, the purchase is cancelled and nobody is charged.</p><Btn>Start</Btn></Act> : null}
    </div>
  );
}

// Sponsor plan item 9: points at placement words that Treas. Reg. 1.513-4(c)(2)(v) lists as advertising. The office decides.
const ACK_KIND: Record<string, string> = { price: 'Price or savings words', comparative: 'Comparative or qualitative words', endorsement: 'Endorsement words', inducement: 'Call to buy' };
const ACK_NOTE = 'If sponsorship payments go to a 501(c)(3) organization, IRC 513(i) and Treas. Reg. 1.513-4(c)(2)(v) treat these kinds of words as advertising, not acknowledgment. A sponsor acknowledgment carries the name, logo, a tagline without comparative words, and a neutral description. Priced or comparative content belongs on the sponsor profile page.';
async function Ads({ back, bizId, bizName, month, report }: { back: string; bizId: string | null; bizName: string; month?: string; report?: string }) {
  const r = await api<{ note: string; canReview: boolean; ads: any[] }>('/v1/governance/ads');
  if (!r.ok) return <ApiNotice error={r} />;
  // RR-127 (S25-0346): results of your business's placements.
  const an = bizId ? await api<any>(`/v1/governance/ads/analytics?businessId=${bizId}`) : null;
  const A = an?.ok ? an.data : null;
  // RR-145 (EIE-0467, 0469, 0475, 0478, 0481, 0482): one month of a sponsor's results. The office opens any sponsor's report from the pipeline (?report=).
  const repBiz = report && /^[0-9a-f-]{36}$/.test(report) ? report : (A && A.placements.length ? bizId : null);
  const mo = month && /^\d{4}-\d{2}$/.test(month) ? month : undefined;
  const R = repBiz ? await api<any>(`/v1/governance/ads/report?businessId=${repBiz}${mo ? `&month=${mo}` : ''}`) : null;
  return (
    <>
    {R && !R.ok ? <ApiNotice error={R} /> : null}
    {R?.ok ? <MonthReport r={R.data} report={report && repBiz === report ? report : undefined} /> : null}
    {A && A.placements.length ? <div className="panel" data-testid="sponsor-analytics"><h2>Sponsor results</h2>
      <div className="grid g4" data-testid="sponsor-totals">
        {([['Seen', A.totals.impressions], ['Clicks', A.totals.clicks], ['Questions', A.totals.inquiries], ['Won deals', `${A.totals.conversions} · ${money(A.totals.conversionValueCents)}`]] as const).map(([l, v]) =>
          <div key={l}><div className="small muted">{l}</div><b className="serif" style={{ fontSize: 26 }}>{v}</b></div>)}
      </div>
      {A.placements.map((p: any) => <div key={p.id} className="row" data-testid="sponsor-result" data-ad={p.id}><div><b>{p.headline}</b> <Tag>{SLOTS.find(s => s[0] === p.slot)?.[1] ?? p.slot}</Tag>
        <div className="small muted">{p.startsOn} to {p.endsOn} · {human(p.status)}</div></div>
        <div className="small">{p.impressions} seen · {p.clicks} clicks{p.clickRatePct != null ? ` (${p.clickRatePct}%)` : ''} · {p.inquiries} questions · {p.conversions} won deals{p.conversionValueCents ? `, ${money(p.conversionValueCents)}` : ''}</div></div>)}
      <div className="small muted" style={{ marginTop: 10 }}>{Object.values(A.definitions).map((d: any) => <p key={d} style={{ margin: '4px 0' }}>{d}</p>)}</div>
    </div> : null}
    <div className="grid g2">
      <div className="panel"><h2>Placements</h2><p className="small muted">{r.data.note}</p>{r.data.ads.length ? r.data.ads.map(a => (
        <div key={a.id} className="row" style={{ display: 'block' }}><div><b>{a.headline}</b> <Tag gold>{human(a.status)}</Tag> <Tag>{SLOTS.find(s => s[0] === a.slot)?.[1]}</Tag></div>
          <div className="small muted">{a.sponsor} · {a.startsOn} to {a.endsOn} · {a.clicks} clicks{a.exclusive ? ' · exclusive' : ''}{a.reviewNote ? ` · ${a.reviewNote}` : ''}</div>
          {a.wordingCheck?.length ? <div className="small" data-testid="ack-check" style={{ marginTop: 6, padding: '8px 10px', border: '1px solid var(--gold-500, #c9a227)', borderRadius: 6 }}>
            <b>Wording check before approval.</b> {a.wordingCheck.map((f: { kind: string; words: string[] }) => `${ACK_KIND[f.kind] ?? f.kind}: ${f.words.join(', ')}`).join('. ')}.
            <div className="muted">{ACK_NOTE}</div></div> : null}
          {r.data.canReview ? <div className="btns">{(['approved', 'rejected', 'paused', 'ended'] as const).filter(d => d !== a.status).map(d => <Act key={d} path={`/v1/governance/ads/${a.id}/review`} back={back}><input type="hidden" name="decision" value={d} /><Btn kind="quiet">{human(d)}</Btn></Act>)}</div> : null}</div>)) : <p className="muted">No placements yet.</p>}</div>
      <Act path="/v1/governance/ads" back={back} className="panel"><h2>Request a placement</h2><div className="grid g2"><Field label="Sponsor name" name="sponsorName" defaultValue={bizName} required /><Pick label="Where it shows" name="slot" options={SLOTS} required /></div>
        {bizId ? <input type="hidden" name="businessId" value={bizId} /> : null}
        <Field label="Headline" name="headline" required /><Field label="Body, 280 characters at most" name="body" type="textarea" rows={2} /><Field label="Link" name="targetUrl" type="url" placeholder="https://" required />
        <div className="grid g2"><Field label="Starts on" name="startsOn" type="date" required /><Field label="Ends on" name="endsOn" type="date" required /></div><Check label="Exclusive in this slot" name="exclusive:b" />
        <p className="small muted">Every placement is reviewed before it runs and is always labeled Sponsored.</p><Btn>Submit for review</Btn></Act>
    </div>
    </>
  );
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
// RR-193: this month next to the month before and the year to date, with the program measures from the sponsor plan.
function ProgramTable({ r }: { r: any }) {
  const cols = [r, r.priorMonth, r.yearToDate];
  const reported = (x: any) => x.program.memberReportedCents == null ? 'Shown once 3 members report' : money(x.program.memberReportedCents);
  const rows: [string, (x: any) => string | number][] = [['Seen', x => x.totals.impressions], ['Clicks', x => x.totals.clicks], ['Questions from placements', x => x.totals.inquiries],
    ['Sponsor page visits', x => x.totals.sponsorPageVisits], ['Member offers claimed', x => x.program.offersClaimed], ['THE NET events that named you', x => x.program.sponsoredEvents],
    ['Sign-ups at those events', x => x.program.eventRegistrations], ['Check-ins at those events', x => x.program.eventCheckIns], ['Introductions proposed', x => x.program.introductionsProposed],
    ['Introductions members accepted', x => x.program.acceptedIntroductions], ['Business members reported doing with you', reported],
    ['Package deliverables done', x => `${x.program.deliverablesDone} of ${x.program.deliverablesTotal}`]];
  return (
    <div style={{ overflowX: 'auto', margin: '14px 0' }}><table className="table" data-testid="sponsor-program-results"><thead><tr><th></th><th>{monthName(r.month)}</th><th>{monthName(r.priorMonth.month)}</th><th>Year to date</th></tr></thead>
      <tbody>{rows.map(([l, f]) => <tr key={l} data-row={l}><td>{l}</td>{cols.map((c, i) => <td key={i}>{f(c)}</td>)}</tr>)}</tbody></table></div>
  );
}
function MonthReport({ r, report }: { r: any; report?: string }) {
  const T = r.totals;
  const figs: [string, string | number][] = [['Seen', T.impressions], ['Clicks', T.clicks], ['Questions from placements', T.inquiries], ['Sponsor page visits', T.sponsorPageVisits],
    ['Questions on the sponsor page', T.sponsorPageQuestions], ['Member page visits', T.memberPageVisits], ['Product views', T.productViews], ['Product inquiries', T.productInquiries],
    ['Won deals', `${T.conversions} · ${money(T.conversionValueCents)}`]];
  return (
    <div className="panel" data-testid="sponsor-month-report"><h2>Monthly sponsor report: {r.business.name}</h2>
      <form method="get" action="/portal/governance" className="btns" style={{ alignItems: 'flex-end' }}>
        <input type="hidden" name="tab" value="ads" />{report ? <input type="hidden" name="report" value={report} /> : null}
        <label className="field" style={{ margin: 0 }}><span>Month</span><select key={r.month} name="month" defaultValue={r.month}>{r.months.map((m: string) => <option key={m} value={m}>{monthName(m)}</option>)}</select></label>
        <button className="btn btn-line" type="submit">Show</button>
      </form>
      <p className="small muted">{monthName(r.month)}, {r.from} to {r.to}{r.partial ? ', month to date' : ''}.</p>
      <div className="grid g3" data-testid="sponsor-month-totals">
        {figs.map(([l, v]) => <div key={l} data-fig={l}><div className="small muted">{l}</div><b className="serif" style={{ fontSize: 24 }}>{v}</b></div>)}
      </div>
      {r.program ? <ProgramTable r={r} /> : null}
      {r.placements.length ? r.placements.map((p: any) => <div key={p.id} className="row" data-testid="sponsor-month-placement" data-ad={p.id}><div><b>{p.headline}</b> <Tag>{SLOTS.find(s => s[0] === p.slot)?.[1] ?? p.slot}</Tag>
        <div className="small muted">{p.startsOn} to {p.endsOn} · {human(p.status)}</div></div>
        <div className="small">{p.impressions} seen · {p.clicks} clicks{p.clickRatePct != null ? ` (${p.clickRatePct}%)` : ''} · {p.inquiries} questions · {p.conversions} won deals{p.conversionValueCents ? `, ${money(p.conversionValueCents)}` : ''}</div></div>)
        : <p className="small muted">No placements ran this month.</p>}
      <div className="small muted" style={{ marginTop: 10 }}>{Object.values(r.definitions).map((d: any) => <p key={d} style={{ margin: '4px 0' }}>{d}</p>)}</div>
    </div>
  );
}
