import { money } from '@/lib/format';
import { Act, Btn, Field, Pick, Tag, human } from '@/components/portal/Kit';

// Grant Agent V4 registers on the website: eligibility rule table, compliance matrix, evidence ledger, tasks and the award record.
const CATS = ['personnel', 'fringe', 'travel', 'equipment', 'supplies', 'contractual', 'construction', 'other', 'indirect'];
const opts = (o: Record<string, string> | undefined) => Object.entries(o ?? {}) as [string, string][];

export function Advisory({ adv, back }: { adv: any; back: string }) {
  if (!adv || adv.acknowledged) return null;
  return (
    <Act path="/v1/grants/advisory/ack" back={back} className="panel" >
      <h2>{adv.title}</h2><p className="small">{adv.text}</p><input type="hidden" name="version" value={adv.version} />
      <p className="small muted">Version {adv.version}. Acknowledge it before starting a project, generating a package or exporting.</p><Btn>I have read and acknowledge this notice</Btn></Act>
  );
}

export function Discover({ q, res, bizId, back, sectors, types }: { q?: string; res: any; bizId: string; back: string; sectors: any[]; types: string[] }) {
  return (
    <div className="panel"><h2>Find grants on Grants.gov</h2>
      <form method="get" action="/portal/grants" className="grid g2"><label className="fld"><span>Keyword</span><input name="q" defaultValue={q ?? ''} minLength={2} required /></label>
        <div style={{ alignSelf: 'end' }}><button className="btn btn-line">Search</button></div></form>
      {q && res ? (!res.available ? <p className="flash bad">{res.message}</p> : (<>
        <p className="small muted">{res.hitCount} results. {res.note}</p>
        {res.results.map((o: any) => (
          <div key={o.id || o.number} className="row"><div><b>{o.title}</b> <Tag>{o.status}</Tag><div className="small muted">{o.agency} · {o.number}{o.closeDate ? ` · closes ${o.closeDate}` : ''}</div>
            {o.url ? <a className="small" href={o.url} target="_blank" rel="noopener noreferrer">Official listing</a> : null}</div>
            <Act path="/v1/grants/acquire" back={back} next="/portal/grants?id={id}">
              <input type="hidden" name="businessId" value={bizId} /><input type="hidden" name="title" value={String(o.title).slice(0, 140)} /><input type="hidden" name="number" value={o.number} />
              <input type="hidden" name="agency" value={String(o.agency).slice(0, 160)} />{o.closeDate ? <input type="hidden" name="closeDate" value={o.closeDate} /> : null}{o.url ? <input type="hidden" name="url" value={o.url} /> : null}
              <Pick label="Industry" name="sectorCode" options={sectors.map((s: any) => [s.code, s.name] as [string, string])} />
              <Pick label="Applicant type" name="applicantType" options={types} /><Btn kind="line">Start a project</Btn></Act></div>))}
      </>)) : <p className="small muted">Results are synopses from the official federal listing. The controlling notice and amendments are retrieved and verified inside the project.</p>}
    </div>
  );
}

export function Eligibility({ id, back, p, ref_ }: { id: string; back: string; p: any; ref_: any }) {
  const g = p.project;
  return (<>
    <div className="grid g2">
      <Act path={`/v1/grants/projects/${id}`} method="PATCH" back={back} className="panel"><h2>Applicant type</h2>
        <Pick label="Applicant type" name="applicantType" options={ref_?.applicantTypes ?? []} defaultValue={g.applicantType ?? ''} />
        <fieldset className="fld"><span>Eligible applicant types named in the notice</span><input type="hidden" name="eligibleTypes:j" value="[]" />
          <div className="grid g2">{(ref_?.applicantTypes ?? []).map((x: string) => <label key={x} className="small chk"><input type="checkbox" name="eligibleTypes:a" value={x} defaultChecked={g.eligibleTypes.includes(x)} /> {x}</label>)}</div></fieldset>
        <Btn>Save applicant type</Btn></Act>
      <div className="panel"><h2>Eligibility result</h2>
        <p>{p.eligibility.computed ? <Tag gold>{human(p.eligibility.computed)}</Tag> : <Tag>Not yet determined</Tag>}</p>
        {p.eligibility.typeStop ? <p className="flash bad">{p.eligibility.typeStop}</p> : null}
        <p className="small muted">Once the notice limits applicant types or a rule is listed, the stage 3 result follows this table. Never invent a fiscal sponsor or partner to overcome an exclusion.</p></div>
    </div>
    <div className="panel"><h2>Rules from the notice</h2>
      {p.rules.length ? p.rules.map((r: any) => (
        <div key={r.id} className="row"><div><b>{r.rule}</b> <Tag gold={r.result === 'pass'}>{human(r.result)}</Tag><div className="small muted">{r.categoryName}{r.citation ? ` · ${r.citation}` : ''}{r.evidence ? ` · evidence: ${r.evidence}` : ''}{r.reason ? ` · ${r.reason}` : ''}{r.cureDeadline ? ` · cure by ${r.cureDeadline}` : ''}</div></div>
          <Act path={`/v1/grants/projects/${id}/rules/${r.id}`} method="PATCH" back={back} inline><Pick label="Result" name="result" options={[['pass', 'Pass'], ['fail', 'Fail'], ['unresolved', 'Unresolved'], ['inapplicable', 'Inapplicable']]} required defaultValue={r.result} />
            <Field label="Reason" name="reason" defaultValue={r.reason ?? ''} /><Btn kind="quiet">Update</Btn></Act>
          <Act path={`/v1/grants/projects/${id}/rules/${r.id}`} method="DELETE" back={back} inline><Btn kind="quiet">Remove</Btn></Act></div>)) : <p className="muted">Add one row for each mandatory rule in the notice.</p>}
    </div>
    <Act path={`/v1/grants/projects/${id}/rules`} back={back} className="panel"><h2>Add a rule</h2>
      <div className="grid g2"><Pick label="Category" name="category" options={opts(ref_?.ruleCategories)} required /><Pick label="Result" name="result" options={[['unresolved', 'Unresolved'], ['pass', 'Pass'], ['fail', 'Fail'], ['inapplicable', 'Inapplicable']]} required /></div>
      <Field label="Rule, in the notice's words" name="rule" type="textarea" rows={2} required /><div className="grid g2"><Field label="Citation (section or page)" name="citation" /><Field label="Applicant evidence" name="evidence" /></div>
      <div className="grid g2"><Field label="Reason (needed for fail or inapplicable)" name="reason" /><Field label="Cure deadline, if the notice states one" name="cureDeadline" type="date" /></div><Btn>Add rule</Btn></Act>
  </>);
}

export function Matrix({ id, back, p, ref_ }: { id: string; back: string; p: any; ref_: any }) {
  return (<div className="grid g2">
    <div className="panel"><h2>Compliance matrix</h2>
      {p.matrix.length ? p.matrix.map((m: any) => (
        <div key={m.id} className="row"><div><b>{m.refNo ? `${m.refNo} ` : ''}{m.requirement}</b> <Tag gold={m.status === 'met'}>{human(m.status)}</Tag> <Tag>{m.kindName}</Tag>
          <div className="small muted">{[m.limitText, m.owner && `owner ${m.owner}`, m.responseSection && `section ${m.responseSection}`, m.dueOn && `due ${m.dueOn}`, m.verification].filter(Boolean).join(' · ')}</div></div>
          <Act path={`/v1/grants/projects/${id}/matrix/${m.id}`} method="PATCH" back={back} inline><Pick label="Status" name="status" options={[['open', 'Open'], ['met', 'Met'], ['not_applicable', 'Not applicable']]} required defaultValue={m.status} /><Btn kind="quiet">Update</Btn></Act>
          <Act path={`/v1/grants/projects/${id}/matrix/${m.id}`} method="DELETE" back={back} inline><Btn kind="quiet">Remove</Btn></Act></div>)) : <p className="muted">Map every shall, must, form, attachment, certification, limit and scoring criterion.</p>}
      <p className="small muted">Open eligibility gates, forms, attachments, certifications and format limits hold the release. Scored criteria do not.</p></div>
    <Act path={`/v1/grants/projects/${id}/matrix`} back={back} className="panel"><h2>Add a requirement</h2>
      <div className="grid g2"><Field label="Original number" name="refNo" /><Pick label="Type" name="kind" options={opts(ref_?.matrixKinds)} required /></div>
      <Field label="Requirement" name="requirement" type="textarea" rows={2} required /><Field label="Word, character, page, font, file size or naming limit, exactly as stated" name="limitText" />
      <div className="grid g2"><Field label="Owner" name="owner" /><Field label="Response section" name="responseSection" /></div>
      <div className="grid g2"><Field label="Evidence" name="evidence" /><Field label="Due" name="dueOn" type="date" /></div><Field label="Verification test" name="verification" /><Btn>Add requirement</Btn></Act>
  </div>);
}

export function Evidence({ id, back, p }: { id: string; back: string; p: any }) {
  return (<div className="grid g2">
    <div className="panel"><h2>Evidence ledger</h2>
      {p.evidence.length ? p.evidence.map((e: any) => (
        <div key={e.id} className="row"><div><b>{e.claimNo ? `${e.claimNo} ` : ''}{e.claim}</b> <Tag gold={e.approved}>{e.approved ? 'Approved' : human(e.basis)}</Tag>{e.stale ? <Tag>Out of date</Tag> : null} <Tag>{human(e.measure)}</Tag>
          <div className="small muted">{[e.sourceTitle, e.locator, e.asOf && `as of ${e.asOf}`, e.validUntil && `valid until ${e.validUntil}`, e.geography, e.unit, e.population, e.owner && `owner ${e.owner}`].filter(Boolean).join(' · ')}</div></div>
          {!e.approved && ['documented', 'applicant_reported'].includes(e.basis) ? <Act path={`/v1/grants/projects/${id}/evidence/${e.id}/approve`} back={back} inline><Btn kind="quiet">Approve</Btn></Act> : null}
          <Act path={`/v1/grants/projects/${id}/evidence/${e.id}`} method="DELETE" back={back} inline><Btn kind="quiet">Remove</Btn></Act></div>)) : <p className="muted">Link each claim to its source, page or cell, date, geography and unit.</p>}
      <p className="small muted">Conflicting or missing evidence and unapproved claims hold the release. Remove unsupported claims from submission text.</p></div>
    <Act path={`/v1/grants/projects/${id}/evidence`} back={back} className="panel"><h2>Add a claim</h2>
      <div className="grid g2"><Field label="Claim ID" name="claimNo" /><Pick label="Source" name="sourceId" options={p.sources.map((s: any) => [s.id, s.title] as [string, string])} /></div>
      <Field label="Claim" name="claim" type="textarea" rows={2} required />
      <div className="grid g3"><Field label="Page or cell" name="locator" /><Field label="Date of the figure" name="asOf" type="date" /><Field label="Valid until" name="validUntil" type="date" /></div>
      <div className="grid g3"><Field label="Geography" name="geography" /><Field label="Unit" name="unit" /><Field label="Population" name="population" /></div>
      <div className="grid g3"><Field label="Owner" name="owner" /><Pick label="Basis" name="basis" options={[['documented', 'Documented'], ['applicant_reported', 'Applicant reported'], ['conflicting', 'Conflicting'], ['missing', 'Missing']]} required />
        <Pick label="Measure" name="measure" options={[['measured', 'Measured result'], ['estimate', 'Estimate'], ['target', 'Target']]} required /></div><Btn>Add claim</Btn></Act>
  </div>);
}

export function Tasks({ id, back, p }: { id: string; back: string; p: any }) {
  return (<div className="grid g2">
    <div className="panel"><h2>Tasks</h2>
      {p.tasks.length ? p.tasks.map((x: any) => (
        <div key={x.id} className="row"><div>{x.done ? <s>{x.title}</s> : <b>{x.title}</b>} {x.origin !== 'manual' ? <Tag>{human(x.origin)}</Tag> : null}<div className="small muted">{x.owner ? `owner ${x.owner}` : 'No owner yet'}{x.dueOn ? ` · due ${x.dueOn}` : ''}</div></div>
          <Act path={`/v1/grants/projects/${id}/tasks/${x.id}`} method="PATCH" back={back} inline bools={['done']}><Field label="Owner" name="owner" defaultValue={x.owner ?? ''} /><Field label="Due" name="dueOn" type="date" defaultValue={x.dueOn ?? ''} />
            <label className="small chk"><input type="checkbox" name="done:b" defaultChecked={x.done} /> Done</label><Btn kind="quiet">Save</Btn></Act></div>)) : <p className="muted">No tasks yet.</p>}</div>
    <Act path={`/v1/grants/projects/${id}/tasks`} back={back} className="panel"><h2>Add a task</h2><Field label="Task" name="title" required />
      <div className="grid g3"><Field label="Owner" name="owner" /><Field label="Due" name="dueOn" type="date" /><Field label="Stage" name="stage:n" type="number" min={1} max={23} /></div><Btn>Add task</Btn></Act>
  </div>);
}

export function Award({ id, back, p, ref_ }: { id: string; back: string; p: any; ref_: any }) {
  const a = p.award;
  return (<>
    <div className="panel"><h2>Award record</h2>
      <div className="kv small"><b>Award</b><span>{a.awardCents == null ? 'Not recorded' : money(a.awardCents)}</span><b>Spent</b><span>{money(a.totalSpentCents)}</span><b>Remaining</b><span>{a.remainingCents == null ? 'Not recorded' : money(a.remainingCents)}</span><b>Match spent</b><span>{money(a.matchSpentCents ?? 0)}</span></div>
      {a.flags.map((f: string) => <p key={f} className="flash bad">{f}</p>)}
      {a.byCategory.map((c: any) => <div key={c.category} className="row small"><span>{human(c.category)}</span><span>{money(c.spentCents)} of {money(c.budgetedCents)} budgeted {c.over ? <Tag>Over</Tag> : null}</span></div>)}
      <p className="small muted">{a.note}</p></div>
    <div className="grid g2">
      <div className="panel"><h2>Receipt, decision and deadlines</h2>
        {a.events.length ? a.events.map((e: any) => (
          <div key={e.id} className="row"><div><b>{e.title}</b> <Tag>{e.kindName}</Tag>{e.kind === 'award_terms' ? (e.reviewed ? <Tag gold>Reviewed</Tag> : <Tag>Needs owner review</Tag>) : null}
            <div className="small muted">{[e.occurredOn && `on ${e.occurredOn}`, e.dueOn && `due ${e.dueOn}`, e.documentedBy && `per ${e.documentedBy}`, e.detail].filter(Boolean).join(' · ')}</div></div>
            {e.kind === 'award_terms' && !e.reviewed ? <Act path={`/v1/grants/projects/${id}/award-events/${e.id}/review`} back={back} inline><Btn kind="quiet">Mark reviewed</Btn></Act> : null}
            <Act path={`/v1/grants/projects/${id}/award-events/${e.id}`} method="DELETE" back={back} inline><Btn kind="quiet">Remove</Btn></Act></div>)) : <p className="muted">Record the receipt separately from validation and award.</p>}</div>
      <Act path={`/v1/grants/projects/${id}/award-events`} back={back} className="panel"><h2>Add an entry</h2>
        <Pick label="Type" name="kind" options={opts(ref_?.awardKinds)} required /><Field label="Title" name="title" required />
        <div className="grid g2"><Field label="Date it happened" name="occurredOn" type="date" /><Field label="Documented due date" name="dueOn" type="date" /></div>
        <Field label="Funder document that states it" name="documentedBy" /><Field label="Detail" name="detail" type="textarea" rows={2} /><Btn>Add entry</Btn></Act>
    </div>
    <div className="grid g2">
      <div className="panel"><h2>Expenses</h2>{a.expenses.length ? a.expenses.map((x: any) => (
        <div key={x.id} className="row small"><span>{x.spentOn} · {human(x.category)} · {x.description}{x.receipt ? ` · ${x.receipt}` : ''} · {x.funding === 'requested' ? 'award funds' : `${human(x.funding)} match`} <Tag gold={x.status === 'verified'}>{human(x.status)}</Tag></span><span>{money(x.amountCents)}
          <Act path={`/v1/grants/projects/${id}/expenses/${x.id}`} method="PATCH" back={back} inline><Pick label="Status" name="status" options={[['pending', 'Pending'], ['verified', 'Verified'], ['rejected', 'Rejected']]} required defaultValue={x.status} /><Btn kind="quiet">Update</Btn></Act>
          <Act path={`/v1/grants/projects/${id}/expenses/${x.id}`} method="DELETE" back={back} inline><Btn kind="quiet">Remove</Btn></Act></span></div>)) : <p className="muted">No expenses recorded.</p>}</div>
      <Act path={`/v1/grants/projects/${id}/expenses`} back={back} className="panel"><h2>Add an expense</h2>
        <div className="grid g2"><Field label="Date" name="spentOn" type="date" required /><Pick label="Category" name="category" options={CATS.map(c => [c, human(c)] as [string, string])} required /></div>
        <Field label="Description" name="description" required /><div className="grid g2"><Field label="Amount in dollars" name="amountCents:c" type="number" step="0.01" min={0.01} required /><Field label="Receipt or invoice" name="receipt" /></div>
        <Pick label="Paid from" name="funding" options={[['requested', 'Award funds'], ['cash', 'Cash match'], ['inkind', 'In-kind match'], ['other', 'Other funds']]} defaultValue="requested" />
        <p className="small muted">An expense is verified only after the award terms are recorded and reviewed by an owner.</p><Btn>Add expense</Btn></Act>
    </div>
  </>);
}
