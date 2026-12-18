import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts, money } from '@/lib/format';
import { Stat, Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Check, Flash, Tag, Tabs, human } from '@/components/portal/Kit';
import { Advisory, Discover, Eligibility, Matrix, Evidence, Tasks, Award } from '@/components/portal/GrantRegisters';
import { Saved, Feeds, Directory, Analytics, Vault, ReviewsRisks, MeasuresPartners, Reports } from '@/components/portal/GrantComplete';

const PIPE: [string, string][] = [['researching', 'Researching'], ['preparing', 'Preparing'], ['submitted', 'Submitted'], ['awarded', 'Awarded'], ['declined', 'Declined'], ['withdrawn', 'Withdrawn']];
const BUDGET_CATS = ['personnel', 'fringe', 'travel', 'equipment', 'supplies', 'contractual', 'construction', 'other', 'indirect'];

export default async function Grants({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/grants');
  if (!biz) return (<><Title>Grant agent</Title><Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }}>Grant projects belong to a member business.</Empty></>);
  const ref = await api<any>('/v1/grants/reference', { auth: false });
  const adv = await api<any>('/v1/grants/advisory');
  if (sp.id) return <Project id={sp.id} tab={sp.tab ?? 'overview'} sp={sp} ref_={ref.ok ? ref.data : null} adv={adv.ok ? adv.data : null} />;
  const list = await api<{ projects: any[] }>('/v1/grants/projects');
  const found = sp.q ? await api<any>(`/v1/grants/discover?keyword=${encodeURIComponent(sp.q)}`) : null;
  const dir = await api<any>('/v1/grants/directory');
  const leads = await api<{ leads: any[] }>('/v1/grants/leads');
  const an = await api<any>('/v1/grants/analytics');
  const feedRes = sp.feed ? await api<any>(`/v1/grants/feeds/${encodeURIComponent(sp.feed)}/search?keyword=${encodeURIComponent(sp.fq ?? '')}`) : null;
  const isAdmin = !!(dir.ok && dir.data.canManageFeeds);
  return (
    <>
      <Title sub="Your private grant workspace. Each opportunity gets its own folder with the notice, evidence, budget and every section of the application." steps={['Find a grant.', 'Check eligibility.', 'Build the application section by section.', 'Submit through the funder.']}>Grant agent</Title>
      <Flash sp={sp} />
      {ref.ok && !ref.data.agent.available ? <p className="flash ok">{ref.data.agent.note}</p> : null}
      <Advisory adv={adv.ok ? adv.data : null} back="/portal/grants" />
      <div className="grid g2">
        <div className="panel"><h2>Your projects</h2>{!list.ok ? <ApiNotice error={list} /> : list.data.projects.length ? list.data.projects.map(p => (
          <div key={p.id} className="row"><div><a href={`/portal/grants?id=${p.id}`}><b>{p.name}</b></a> <Tag gold>{human(p.pipeline)}</Tag>
            <div className="small muted">{p.funder ?? 'Funder not recorded'}{p.closeAt ? ` · closes ${dateParts(p.closeAt).long}` : ''} · {p.stagesDone} of 23 stages · eligibility {p.eligibility ?? 'not checked'}</div></div></div>
        )) : <p className="muted">No grant projects yet.</p>}</div>
        <Act path="/v1/grants/projects" back="/portal/grants" next="/portal/grants?id={id}" className="panel"><h2>New grant project</h2><input type="hidden" name="businessId" value={biz.id} />
          <Field label="Project name" name="name" required /><div className="grid g2"><Field label="Funder or issuing agency" name="funder" /><Field label="Opportunity number" name="opportunityNo" /></div>
          <div className="grid g2"><Field label="Official listing link" name="listingUrl" type="url" placeholder="https://" /><Field label="Application deadline" name="closeAt:dt" type="datetime-local" /></div>
          <div className="grid g2"><Field label="Funding ceiling in dollars" name="ceilingCents:c" type="number" step="0.01" min={0} /><Field label="Applicant legal name" name="applicantLegalName" defaultValue={biz.name} /></div>
          <div className="grid g2"><Pick label="Industry" name="sectorCode" options={(ref.ok ? ref.data.sectors : []).map((x: any) => [x.code, x.name] as [string, string])} />
            <Pick label="Applicant type" name="applicantType" options={ref.ok ? ref.data.applicantTypes : []} /></div>
          <Field label="Project summary" name="summary" type="textarea" rows={3} /><Btn>Create project</Btn></Act>
      </div>
      <Discover q={sp.q} res={found?.ok ? found.data : found ? { available: false, message: found.message ?? 'The search could not run.' } : null} bizId={biz.id} back={`/portal/grants${sp.q ? `?q=${encodeURIComponent(sp.q)}` : ''}`}
        sectors={ref.ok ? ref.data.sectors : []} types={ref.ok ? ref.data.applicantTypes : []} />
      <Feeds dir={dir.ok ? dir.data : null} res={feedRes ? (feedRes.ok ? feedRes.data : { available: false, message: feedRes.message ?? 'The feed could not be searched.' }) : null} fid={sp.feed} q={sp.fq} bizId={biz.id}
        back={`/portal/grants${sp.feed ? `?feed=${encodeURIComponent(sp.feed)}&fq=${encodeURIComponent(sp.fq ?? '')}` : ''}`} isAdmin={isAdmin} />
      <Saved leads={leads.ok ? leads.data.leads : []} bizId={biz.id} back="/portal/grants" dir={dir.ok ? dir.data : null} sectors={ref.ok ? ref.data.sectors : []} types={ref.ok ? ref.data.applicantTypes : []} imp={sp.imp} />
      <Analytics an={an.ok ? an.data : null} />
      <Directory dir={dir.ok ? dir.data : null} />
      {ref.ok ? <div className="panel"><h2>Official funding sources</h2>{ref.data.officialSources.map((s: any) => (
        <div key={s.url} className="row"><div><a href={s.url} target="_blank" rel="noopener noreferrer"><b>{s.name}</b></a><div className="small muted">{s.scope} · {s.access}</div></div><Tag>{s.kind}</Tag></div>))}</div> : null}
    </>
  );
}

async function Project({ id, tab, sp, ref_, adv }: { id: string; tab: string; sp: { err?: string; ok?: string }; ref_: any; adv: any }) {
  const r = await api<any>(`/v1/grants/projects/${id}`);
  const dirR = await api<any>('/v1/grants/directory'); const dir = dirR.ok ? dirR.data : null;
  if (!r.ok) return (<><Title>Grant agent</Title><ApiNotice error={r} /></>);
  const { project: g, sources, stages, budget, releaseIssues, changes = [], packages = [] } = r.data;
  const back = `/portal/grants?id=${id}&tab=${tab}`;
  const done = stages.filter((s: any) => s.content).length;
  return (
    <>
      <Title sub={`${g.funder ?? 'Funder not recorded'}${g.closeAt ? ` · closes ${dateParts(g.closeAt).long} ${g.closeTz}` : ''}`}>{g.name}</Title>
      <Flash sp={sp} />
      <Advisory adv={adv} back={back} />
      <div className="grid g4" style={{ marginBottom: 20 }}><Stat n={`${done} of 23`} label="Stages written" gold /><Stat n={sources.length} label="Sources on file" /><Stat n={money(budget.requested)} label="Supported request" gold />
        <Stat n={releaseIssues.length ? `${releaseIssues.length} open` : 'Clear'} label="Release check" /></div>
      <Tabs base={`/portal/grants?id=${id}&x=1`} current={tab} tabs={[['overview', 'Overview'], ['sources', 'Sources'], ['eligibility', 'Eligibility'], ['matrix', 'Compliance matrix'], ['evidence', 'Evidence'], ['vault', 'Documents and forms'], ['stages', 'Stages'], ['budget', 'Budget'],
        ['reviews', 'Reviews and risks'], ['measures', 'Measures and partners'], ['tasks', 'Tasks'], ['release', 'Review and export'], ['award', 'Award']]} />
      {tab === 'vault' && <Vault id={id} back={back} p={r.data} />}
      {tab === 'reviews' && <ReviewsRisks id={id} back={back} p={r.data} />}
      {tab === 'measures' && <MeasuresPartners id={id} back={back} p={r.data} />}
      {tab === 'award' && <Reports id={id} back={back} p={r.data} />}
      {tab === 'eligibility' && <Eligibility id={id} back={back} p={r.data} ref_={ref_} />}
      {tab === 'matrix' && <Matrix id={id} back={back} p={r.data} ref_={ref_} />}
      {tab === 'evidence' && <Evidence id={id} back={back} p={r.data} />}
      {tab === 'tasks' && <Tasks id={id} back={back} p={r.data} />}
      {tab === 'award' && <Award id={id} back={back} p={r.data} ref_={ref_} />}
      {tab === 'overview' && (<div className="grid g2">
        <Act path={`/v1/grants/projects/${id}`} method="PATCH" back={back} className="panel"><h2>Industry and AI use</h2>
          <Pick label="Industry" name="sectorCode" options={(ref_?.sectors ?? []).map((x: any) => [x.code, x.name] as [string, string])} defaultValue={g.sectorCode ?? ''} />
          {r.data.sector ? <p className="small muted">{r.data.sector.examples}. Evidence to gather: {r.data.sector.evidence.join(', ')}.</p> : null}
          <Field label="Project vocabulary and evidence list (for any specialty without a preset)" name="vocabulary" type="textarea" rows={2} defaultValue={g.vocabulary ?? ''} />
          <Pick label="AI use under the notice" name="aiPolicy" options={Object.entries(ref_?.aiPolicies ?? {}) as [string, string][]} required defaultValue={g.aiPolicy} />
          <Field label="Where the notice says so" name="aiPolicyCite" defaultValue={g.aiPolicyCite ?? ''} /><p className="small muted">{r.data.aiUse.note}</p><Btn>Save</Btn></Act>
        <Act path={`/v1/grants/projects/${id}/notice-check`} back={back} className="panel" bools={['amendmentFound']}><h2>Recheck the notice</h2>
          <p className="small muted">{g.noticeCheckedAt ? `Last rechecked ${dateParts(g.noticeCheckedAt).long}: ${g.noticeCheckNote}` : 'Not rechecked yet.'} Recheck current amendments before finalizing.</p>
          <Field label="What you checked" name="note" required /><label className="small chk"><input type="checkbox" name="amendmentFound:b" /> A new amendment was found</label><Btn kind="line">Record the recheck</Btn></Act>
      </div>)}
      {tab === 'overview' && (
        <Act path={`/v1/grants/projects/${id}`} method="PATCH" back={back} className="panel"><h2>Project details</h2>
          <div className="grid g3"><Pick label="Pipeline" name="pipeline" options={PIPE} required defaultValue={g.pipeline} /><Field label="Entity type" name="entityType" defaultValue={g.entityType ?? ''} /><Field label="Project location" name="location" defaultValue={g.location ?? ''} /></div>
          <div className="grid g3"><Field label="Match percent" name="matchPct:n" type="number" min={0} max={99} step="0.01" defaultValue={g.matchPct ?? ''} />
            <Pick label="Match basis" name="matchBasis" options={[['total', 'Percent of total project cost'], ['requested', 'Percent of requested funds'], ['fixed', 'Fixed amount']]} defaultValue={g.matchBasis ?? ''} />
            <Field label="Fixed match in dollars" name="matchFixedCents:c" type="number" step="0.01" min={0} /></div>
          <Field label="Summary" name="summary" type="textarea" rows={3} defaultValue={g.summary ?? ''} />
          <div className="grid g3"><Field label="Submitted on" name="submittedAt:dt" type="datetime-local" /><Field label="Receipt reference" name="receiptRef" defaultValue={g.receiptRef ?? ''} /><Pick label="Decision" name="decision" options={[['pending', 'Pending'], ['awarded', 'Awarded'], ['declined', 'Declined']]} defaultValue={g.decision ?? ''} /></div>
          <div className="grid g2"><Pick label="Funding type" name="fundingType" options={(dir?.fundingTypes ?? []).map((x: string) => [x, x] as [string, string])} defaultValue={g.fundingType ?? ''} />
            <Pick label="Jurisdiction" name="jurisdiction" options={(dir?.jurisdictions ?? []).map((j: any) => [j.code, j.name] as [string, string])} defaultValue={g.jurisdiction ?? ''} /></div>
          <div className="grid g2"><Field label="Indirect cost authority (rate agreement or de minimis basis)" name="indirectAuthority" defaultValue={g.indirectAuthority ?? ''} />
            <Field label="Indirect cost base" name="indirectBase" defaultValue={g.indirectBase ?? ''} placeholder="Modified total direct costs" />
            <Field label="Exclusions from the base" name="indirectExclusions" defaultValue={g.indirectExclusions ?? ''} />
            <Field label="Minimum award in dollars" name="minAwardCents:c" type="number" step="0.01" min={0} defaultValue={g.minAwardCents == null ? '' : g.minAwardCents / 100} /></div>
          <div className="grid g2"><Field label="Submission route" name="submissionRoute" defaultValue={g.submissionRoute ?? ''} placeholder="Grants.gov Workspace, funder portal or email address in the notice" /><Field label="Final owner" name="finalOwner" defaultValue={g.finalOwner ?? ''} /></div>
          <Btn>Save</Btn></Act>)}
      {tab === 'sources' && (
        <div className="grid g2">
          <div className="panel"><h2>Sources</h2>{sources.length ? sources.map((s: any) => (
            <div key={s.id} className="row"><div><b>{s.title}</b> <Tag>{s.kindName}</Tag><div className="small muted">{s.version ? `version ${s.version} · ` : ''}{s.retrievedOn ? `retrieved ${s.retrievedOn}` : ''}{s.kind === 'partner' ? (s.signed ? ' · signed' : ' · not signed') : ''}{s.supersededBy ? ` · superseded by ${s.supersededBy}` : ''}</div>{s.url ? <a className="small" href={s.url} target="_blank" rel="noopener noreferrer">Open</a> : null}</div>
              <Act path={`/v1/grants/projects/${id}/sources/${s.id}`} method="DELETE" back={back}><Btn kind="quiet">Remove</Btn></Act></div>)) : <p className="muted">Start with the controlling funding notice.</p>}</div>
          <Act path={`/v1/grants/projects/${id}/sources`} back={back} className="panel"><h2>Add a source</h2>
            <div className="grid g2"><Pick label="Type" name="kind" options={Object.entries(ref_?.sourceKinds ?? {}) as [string, string][]} required /><Field label="Title" name="title" required /></div>
            <Field label="Link" name="url" type="url" placeholder="https://" /><div className="grid g2"><Field label="Version" name="version" /><Field label="Retrieved on" name="retrievedOn" type="date" /></div>
            <Field label="Text of the source, if no link" name="excerpt" type="textarea" rows={3} />
            <Pick label="Replaces an earlier source" name="supersedesId" options={sources.map((s: any) => [s.id, s.title] as [string, string])} />
            <label className="small chk"><input type="checkbox" name="signed:b" /> Partner commitment is signed</label><Btn>Add source</Btn></Act>
        </div>)}
      {tab === 'stages' && (<details className="panel"><summary><b>Grant writing agent instructions and industry adaptation guide</b></summary>
        <p className="small" style={{ marginTop: 10 }}>{ref_?.instructions}</p><p className="small">{ref_?.industryGuide}</p></details>)}
      {tab === 'stages' && stages.map((s: any) => (
        <details key={s.n} className="panel" open={!s.content && s.n === (stages.find((x: any) => !x.content)?.n)}>
          <summary><b>Stage {s.n}. {s.title}</b> {s.content ? (s.stale ? <Tag>Out of date</Tag> : s.approved ? <Tag gold>Approved</Tag> : <Tag>Waiting for approval</Tag>) : <Tag>Not started</Tag>}{s.decision === 'blocked' ? <Tag>Blocked</Tag> : s.decision === 'needs_evidence' ? <Tag>Needs evidence</Tag> : null}</summary>
          <p className="small muted" style={{ marginTop: 10 }}>{s.instructions}</p>
          <Act path={`/v1/grants/projects/${id}/stages/${s.n}`} method="PUT" back={`${back}#s${s.n}`}>
            <Field label="Stage text" name="content" type="textarea" rows={8} required defaultValue={s.content ?? ''} />
            <Field label="Next step" name="nextStep" defaultValue={s.nextStep ?? ''} />
            {sources.length ? <fieldset className="fld"><span>Source references</span><input type="hidden" name="sourceIds:j" value="[]" />
              {sources.map((x: any) => <label key={x.id} className="small chk"><input type="checkbox" name="sourceIds:a" value={x.id} defaultChecked={(s.sourceIds ?? []).includes(x.id)} /> {x.title}</label>)}</fieldset> : null}
            <div className="grid g2">{s.n === 3 ? (r.data.eligibility.computed ? <p className="small">Eligibility follows the rule table: <b>{human(r.data.eligibility.computed)}</b></p>
              : <Pick label="Eligibility result" name="eligibility" options={[['pass', 'Eligible'], ['fail', 'Not eligible'], ['unresolved', 'Unresolved']]} required defaultValue={s.eligibility ?? ''} />) : null}
              <Pick label="Decision" name="decision" options={[['ready_for_review', 'Ready for review'], ['needs_evidence', 'Needs evidence'], ['blocked', 'Blocked']]} required defaultValue={s.decision ?? 'ready_for_review'} /></div>
            <Btn kind="line">Save stage</Btn></Act>
          {(s.openItems ?? []).map((o: any) => <div key={o.item} className="row small"><span>{o.mandatory ? 'Mandatory' : 'Optional'}: {o.item}</span>{o.cleared ? <Tag gold>Cleared</Tag> : <Act path={`/v1/grants/projects/${id}/stages/${s.n}/clear`} back={back}><input type="hidden" name="item" value={o.item} /><input name="note" placeholder="How it was resolved" required aria-label="Resolution" /><Btn kind="quiet">Clear</Btn></Act>}</div>)}
          {s.content && !s.approved && !s.stale ? <Act path={`/v1/grants/projects/${id}/stages/${s.n}/approve`} back={back}><Btn>Approve stage {s.n}</Btn></Act> : null}
        </details>))}
      {tab === 'budget' && (
        <div className="grid g2">
          <div className="panel"><h2>Budget lines</h2>{budget.lines.length ? budget.lines.map((l: any) => (
            <div key={l.id} className="row"><div><b>{l.description}</b> <Tag>{human(l.fundingSource)}</Tag><div className="small muted">{human(l.category)} · {l.qty} × {money(l.rateCents)} = {money(l.total)}{l.evidence ? '' : ' · no cost evidence, excluded'}</div></div>
              <Act path={`/v1/grants/projects/${id}/budget/${l.id}`} method="DELETE" back={back}><Btn kind="quiet">Remove</Btn></Act></div>)) : <p className="muted">No budget lines yet.</p>}
            <div className="kv small" style={{ marginTop: 14 }}><b>Requested</b><span>{money(budget.requested)}</span><b>Cash match</b><span>{money(budget.cash)}</span><b>In-kind match</b><span>{money(budget.inKind)}</span>
              <b>Match required</b><span>{budget.matchRequired == null ? budget.matchNote || 'None' : money(budget.matchRequired)}</span><b>Excluded, no evidence</b><span>{money(budget.unsupportedTotal)}</span></div></div>
          <Act path={`/v1/grants/projects/${id}/budget`} back={back} className="panel"><h2>Add a budget line</h2>
            <div className="grid g2"><Pick label="Category" name="category" options={BUDGET_CATS.map(c => [c, human(c)] as [string, string])} required /><Pick label="Paid by" name="fundingSource" options={[['requested', 'Requested from the funder'], ['cash', 'Cash match'], ['inkind', 'In-kind match'], ['other', 'Other funds']]} required /></div>
            <Field label="Description" name="description" required /><div className="grid g2"><Field label="Quantity" name="qty:n" type="number" step="0.01" min={0.01} required /><Field label="Rate in dollars" name="rateCents:c" type="number" step="0.01" min={0} required /></div>
            <Field label="Cost evidence (quote, payroll record, catalog price)" name="evidence" /><Btn>Add line</Btn></Act>
        </div>)}
      {tab === 'release' && (
        <div className="panel"><h2>Review and export</h2>
          {releaseIssues.length ? (<><p className="flash bad">Release is on hold. Clear these items before the submission package can be exported.</p>{releaseIssues.map((i: string) => <div key={i} className="row small">{i}</div>)}</>)
            : <p className="flash ok">Every mandatory requirement is cleared and every stage is approved.</p>}
          <div className="btns" style={{ marginTop: 14 }}>
            {!releaseIssues.length ? <><a className="btn btn-gold" href={`/api/grants/${id}/package?format=docx`}>Application, Word</a><a className="btn btn-gold" href={`/api/grants/${id}/package?format=pdf`}>Application, PDF</a></> : null}
            <a className="btn btn-line" href={`/api/grants/${id}/readiness?format=docx`}>Readiness report, Word</a><a className="btn btn-line" href={`/api/grants/${id}/readiness?format=pdf`}>Readiness report, PDF</a>
          </div>
          {!releaseIssues.length ? <Act path={`/v1/grants/projects/${id}/package/release`} back={back} className="btns" ><Btn>Generate the release package</Btn></Act> : null}
          {packages.map((k: any) => <div key={k.revision} style={{ marginTop: 14 }}><h3>Revision {k.revision}</h3><div className="small muted">{dateParts(k.createdAt).long} · {g.submissionRoute ?? ''} · {g.closeTz} · final owner {g.finalOwner ?? ''}</div>
            {k.manifest.map((m: any) => <div key={m.file} className="row small"><a href={`/api/grants/${id}/file?rev=${k.revision}&name=${encodeURIComponent(m.file)}`}>{m.file}</a><span className="muted">{m.bytes.toLocaleString()} bytes · SHA-256 {m.sha256}</span></div>)}</div>)}
          {changes.length ? <><h3 style={{ marginTop: 18 }}>Changes and conflicts</h3>{changes.map((c: any) => <div key={c.id} className="row small"><span>{c.kind === 'conflict' ? 'Conflict' : 'Change'}: {c.summary}{c.affectedStages?.length ? ` · stages to rerun ${c.affectedStages.join(', ')}` : ''}</span>
            {c.kind === 'conflict' && !c.cleared ? <Act path={`/v1/grants/projects/${id}/changes/${c.id}/clear`} back={back}><Btn kind="quiet">Mark reviewed</Btn></Act> : c.kind === 'conflict' ? <Tag gold>Reviewed</Tag> : null}</div>)}</> : null}
          <p className="small muted" style={{ marginTop: 12 }}>The platform never submits an application. The business files it through the funder’s own system.</p></div>)}
      <p className="small"><a href="/portal/grants">All grant projects</a></p>
    </>
  );
}
