import { dateParts, money } from '@/lib/format';
import { Act, Btn, Field, Pick, Tag, human } from '@/components/portal/Kit';

// Grant Agent V4 package, remaining parts on the website: saved opportunities with CSV import and state feeds, the jurisdiction directory,
// the document vault, official forms, review findings, risks, measures, partner commitments, award reports and analytics.
const o = (xs: string[]) => xs.map(x => [x, human(x)] as [string, string]);
const srcOpts = (p: any) => (p.sources ?? []).map((s: any) => [s.id, s.title] as [string, string]);
const docOpts = (p: any) => (p.documents ?? []).map((d: any) => [d.id, d.title] as [string, string]);
const kb = (n: number | null) => n == null ? '' : n < 1024 ? `${n} bytes` : `${Math.round(n / 1024).toLocaleString()} KB`;

export function Saved({ leads, bizId, back, dir, sectors, types, imp }: { leads: any[]; bizId: string; back: string; dir: any; sectors: any[]; types: string[]; imp?: string }) {
  return (<>
    <div className="panel"><h2>Saved opportunities</h2>
      {imp ? <p className="flash ok">{imp}</p> : null}
      {leads.length ? leads.map(l => (
        <div key={l.id} className="row"><div><b>{l.title}</b> <Tag>{l.status}</Tag>{l.fundingType ? <Tag>{l.fundingType}</Tag> : null}
          <div className="small muted">{l.issuer}{l.number ? ` · ${l.number}` : ''}{l.closeDate ? ` · closes ${l.closeDate}` : ''} · {l.origin === 'csv' ? 'imported file' : l.origin === 'manual' ? 'added by hand' : 'state feed'}</div>
          <a className="small" href={l.url} target="_blank" rel="noopener noreferrer">Official listing</a>{l.sourceCheckedAt ? <span className="small muted" data-testid="lead-source-checked"> · Official source checked {dateParts(l.sourceCheckedAt).full} {dateParts(l.sourceCheckedAt).time}</span> : null}</div>
          {l.projectId ? <a className="btn btn-line" href={`/portal/grants?id=${l.projectId}`}>Open project</a> : (
            <Act path={`/v1/grants/leads/${l.id}/acquire`} back={back} next="/portal/grants?id={id}" inline>
              <Pick label="Industry" name="sectorCode" options={sectors.map((s: any) => [s.code, s.name] as [string, string])} />
              <Pick label="Applicant type" name="applicantType" options={types} /><Btn kind="line">Start a project</Btn></Act>)}
          <Act path={`/v1/grants/leads/${l.id}`} method="DELETE" back={back} inline><Btn kind="quiet">Remove</Btn></Act></div>)) : <p className="muted">Save opportunities from a state feed, a file or by hand, then start a project from any of them.</p>}
    </div>
    <div className="grid g2">
      <form method="post" action="/api/grants/import" encType="multipart/form-data" className="panel"><h2>Import opportunities from a file</h2>
        <input type="hidden" name="businessId" value={bizId} />
        <label className="fld"><span>CSV file</span><input type="file" name="file" accept=".csv,text/csv" required /></label>
        <Pick label="Funding type for these rows" name="fundingType" options={(dir?.fundingTypes ?? []).map((x: string) => [x, x] as [string, string])} defaultValue="Other financial assistance" />
        <p className="small muted">Use the headings id, title, issuer, number, status, url, category, eligibility, geography, open_date, close_date, min_award, max_award, description. The California dataset file is recognized as it is published, and its loan records are left out. Preview first, then import the same file.</p>
        <div className="btns"><button className="btn btn-line" name="confirm" value="0">Preview</button><button className="btn btn-gold" name="confirm" value="1">Import</button></div></form>
      <Act path="/v1/grants/leads" back={back} className="panel"><h2>Add an opportunity by hand</h2><input type="hidden" name="businessId" value={bizId} />
        <Field label="Title" name="title" required /><div className="grid g2"><Field label="Issuing office" name="issuer" required /><Field label="Opportunity number" name="number" /></div>
        <div className="grid g2"><Field label="Official link" name="url" type="url" placeholder="https://" required /><Field label="Closing date" name="closeDate" type="date" /></div>
        <div className="grid g2"><Pick label="Funding type" name="fundingType" options={(dir?.fundingTypes ?? []).map((x: string) => [x, x] as [string, string])} /><Field label="Status" name="status" defaultValue="Open" /></div>
        <Btn>Save opportunity</Btn></Act>
    </div>
  </>);
}

export function Feeds({ dir, res, fid, q, bizId, back, isAdmin }: { dir: any; res: any; fid?: string; q?: string; bizId: string; back: string; isAdmin: boolean }) {
  const feeds = dir?.feeds ?? [];
  return (
    <div className="panel"><h2>State and local grant feeds</h2>
      <form method="get" action="/portal/grants" className="grid g3"><label className="fld"><span>Feed</span><select name="feed" defaultValue={fid ?? feeds[0]?.id}>{feeds.map((f: any) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
        <label className="fld"><span>Keyword</span><input name="fq" defaultValue={q ?? ''} /></label><div style={{ alignSelf: 'end' }}><button className="btn btn-line">Search the feed</button></div></form>
      {res ? (!res.available ? <p className="flash bad">{res.message ?? 'The feed has no records yet.'}</p> : (<>
        {res.message ? <p className="flash bad">{res.message}</p> : null}
        <p className="small muted">{res.results.length} records shown from {res.feed.name}, retrieved {String(res.retrievedAt).slice(0, 10)}. {res.note} <a href={res.feed.source} target="_blank" rel="noopener noreferrer">Official source</a></p>
        {res.results.map((r: any) => (
          <div key={r.externalId} className="row"><div><b>{r.title}</b> <Tag>{r.status}</Tag><div className="small muted">{r.issuer}{r.closeDate ? ` · closes ${r.closeDate}` : ''}{r.geography ? ` · ${r.geography}` : ''}</div>
            <a className="small" href={r.url} target="_blank" rel="noopener noreferrer">Official listing</a></div>
            <Act path={`/v1/grants/feeds/${res.feed.id}/save`} back={back} inline><input type="hidden" name="businessId" value={bizId} /><input type="hidden" name="externalId" value={r.externalId} /><Btn kind="line">Save</Btn></Act></div>))}
      </>)) : <p className="small muted">The California Grants Portal dataset is built in. Records are synopses; verify every date and rule in the controlling notice.</p>}
      {isAdmin ? <details style={{ marginTop: 14 }}><summary><b>Manage feeds</b></summary>
        {feeds.map((f: any) => <div key={f.id} className="row small"><span>{f.name} · {f.records} records{f.retrievedAt ? ` · retrieved ${String(f.retrievedAt).slice(0, 10)}` : ''}{f.lastError ? ` · last refresh failed: ${f.lastError}` : ''}</span>
          {!f.builtIn ? <Act path={`/v1/grants/feeds/${f.id}`} method="DELETE" back={back} inline><Btn kind="quiet">Remove</Btn></Act> : null}</div>)}
        <form method="post" action="/api/grants/feed-load" encType="multipart/form-data" className="grid g3" style={{ marginTop: 10 }}>
          <label className="fld"><span>Feed</span><select name="feed">{feeds.map((f: any) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
          <label className="fld"><span>File downloaded from the official source</span><input type="file" name="file" accept=".csv,.json,text/csv,application/json" required /></label>
          <div style={{ alignSelf: 'end' }}><button className="btn btn-line">Load the file</button></div></form>
        <p className="small muted">Use this when the server cannot reach the source. The same field mapping and checks apply.</p>
        <Act path="/v1/grants/feeds" back={back} className="grid g2" ><h3>Add a feed</h3><span />
          <Field label="Identifier (lowercase letters, numbers, dashes)" name="id" required /><Field label="Name" name="name" required />
          <Pick label="Funding type" name="fundingType" options={(dir?.fundingTypes ?? []).map((x: string) => [x, x] as [string, string])} required /><Pick label="Format" name="format" options={[['csv', 'CSV'], ['json', 'JSON']]} required />
          <Field label="Feed link" name="url" type="url" required /><Field label="Official source page" name="sourceUrl" type="url" />
          <Field label="Path to the records in JSON (dot separated)" name="itemsPath" /><span />
          <Field label="Field for the record id" name="fields.id" required /><Field label="Field for the title" name="fields.title" required />
          <Field label="Field for the issuing office" name="fields.issuer" required /><Field label="Field for the official link" name="fields.sourceUrl" required />
          <Field label="Field for the status" name="fields.status" required /><Field label="Field for the closing date" name="fields.closeDate" />
          <Field label="Only include rows where this field" name="includeField" /><Field label="has one of these values (comma separated)" name="includeValues:a" />
          <Btn>Add feed</Btn></Act>
      </details> : null}
    </div>
  );
}

export function Directory({ dir }: { dir: any }) {
  if (!dir) return null;
  return (
    <details className="panel"><summary><b>Jurisdiction directory</b></summary>
      <p className="small muted">{dir.note}</p>
      <div className="grid g4">{dir.jurisdictions.map((j: any) => <a key={j.code} className="small" href={j.directory} target="_blank" rel="noopener noreferrer">{j.name}</a>)}</div>
      <h3 style={{ marginTop: 12 }}>Research directories</h3>
      {dir.researchDirectories.map((r: any) => <div key={r.url} className="row small"><a href={r.url} target="_blank" rel="noopener noreferrer">{r.name}</a><span className="muted">{r.category} · {r.notes}</span></div>)}
    </details>
  );
}

export function Analytics({ an }: { an: any }) {
  if (!an) return null;
  return (
    <div className="panel"><h2>Your grant numbers</h2>
      <div className="kv small"><b>Projects</b><span>{an.projects}</span><b>Awarded</b><span>{money(an.awardedCents)}</span><b>Decided</b><span>{an.decided} ({an.won} awarded, {an.declined} declined)</span>
        <b>Win rate</b><span>{an.winRatePct == null ? 'No decisions yet' : `${an.winRatePct}%`}</span><b>Deadlines in the next 30 days</b><span>{an.deadlinesNext30Days}</span><b>Open tasks</b><span>{an.openTasks}</span><b>Saved opportunities</b><span>{an.savedOpportunities}</span></div>
      <p className="small muted">{an.note} <a href="/api/grants/calendar">Download every grant date as a calendar file</a></p></div>
  );
}

export function Vault({ id, back, p }: { id: string; back: string; p: any }) {
  return (<>
    <div className="grid g2">
      <div className="panel"><h2>Document vault</h2>
        {p.documents.length ? p.documents.map((d: any) => (
          <div key={d.id} className="row"><div><b>{d.title}</b> <Tag gold={d.status === 'verified' || d.status === 'signed_externally'}>{human(d.status)}</Tag>{d.required ? <Tag>Required</Tag> : null}
            <div className="small muted">{[d.kind, d.version && `version ${d.version}`, d.filename && `${d.filename}, ${kb(d.sizeBytes)}`, d.sha256 && `SHA-256 ${d.sha256}`, d.filename && (d.scanned ? 'scanned' : 'no scanner configured'), d.pageCount != null && `${d.pageCount} pages${d.pageLimit ? ` of ${d.pageLimit} allowed` : ''}`, d.pageCount == null && d.pageLimit && `limit ${d.pageLimit} pages`, d.validUntil && (d.expired ? `expired ${d.validUntil}` : `current until ${d.validUntil}`)].filter(Boolean).join(' · ')}</div>
            {d.filename ? <a className="small" href={`/api/grants/${id}/vault?did=${d.id}`}>Download</a> : null}
            <form method="post" action={`/api/grants/${id}/upload`} encType="multipart/form-data" className="btns" style={{ marginTop: 6 }}><input type="hidden" name="did" value={d.id} />
              <input type="file" name="file" required /><button className="btn btn-quiet">{d.filename ? 'Replace file' : 'Upload file'}</button></form></div>
            <Act path={`/v1/grants/projects/${id}/documents/${d.id}`} method="PATCH" back={back} inline><Pick label="Status" name="status" options={[['missing', 'Missing'], ['uploaded', 'Uploaded'], ['verified', 'Verified'], ['signed_externally', 'Signed outside the platform']]} required defaultValue={d.status} />
              <Field label="Page limit" name="pageLimit:n" type="number" min={1} defaultValue={d.pageLimit ?? ''} />{d.contentType !== 'application/pdf' ? <Field label="Pages" name="pageCount:n" type="number" min={0} defaultValue={d.pageCount ?? ''} /> : null}
              <Field label="Current until" name="validUntil" type="date" defaultValue={d.validUntil ?? ''} /><Btn kind="quiet">Update</Btn></Act>
            <Act path={`/v1/grants/projects/${id}/documents/${d.id}`} method="DELETE" back={back} inline><Btn kind="quiet">Remove</Btn></Act></div>)) : <p className="muted">List every attachment the notice requires, then upload each file.</p>}
        <p className="small muted">Allowed: PDF, Word, Excel, PowerPoint, OpenDocument, text, CSV, RTF, images and ZIP up to 5 MB. The file content must match its type and programs are refused. An owner or manager verifies documents.</p></div>
      <Act path={`/v1/grants/projects/${id}/documents`} back={back} className="panel" bools={['required']}><h2>Add a document</h2>
        <Field label="Title" name="title" required /><div className="grid g2"><Field label="Kind" name="kind" placeholder="Eligibility, financial, letter of support" /><Field label="Version" name="version" /></div>
        <div className="grid g2"><Field label="Page limit in the notice" name="pageLimit:n" type="number" min={1} /><Field label="Current until" name="validUntil" type="date" /></div>
        <label className="small chk"><input type="checkbox" name="required:b" /> Required by the notice</label><Field label="Notes" name="notes" /><Btn>Add document</Btn></Act>
    </div>
    <div className="grid g2">
      <div className="panel"><h2>Official forms</h2>
        {p.forms.length ? p.forms.map((f: any) => (
          <div key={f.id} className="row"><div><b>{f.title}</b>{f.formNumber ? ` (${f.formNumber})` : ''} <Tag gold={f.status === 'verified' || f.status === 'signed_externally'}>{human(f.status)}</Tag><div className="small muted">version {f.version}{f.signer ? ` · signer ${f.signer}` : ''}</div>
            {(f.fieldMap ?? []).map((m: any, i: number) => <div key={i} className="small">{m.checked ? 'Checked' : 'Open'}: {m.field} = {m.value || 'no value'}{m.source ? ` · source: ${m.source}` : ''}{m.validation ? ` · rule: ${m.validation}` : ''}{m.sourceId ? ` · source: ${(p.sources.find((s: any) => s.id === m.sourceId) ?? {}).title ?? ''}` : ''}</div>)}
            <Act path={`/v1/grants/projects/${id}/forms/${f.id}`} method="PATCH" back={back} inline><details><summary className="small">Edit the field map</summary><Field label="Field map, one field per line: field | value | source | validation rule | checked (yes or no)" name="fieldMapText" type="textarea" rows={4}
                defaultValue={(f.fieldMap ?? []).map((m: any) => [m.field, m.value, m.source ?? '', m.validation, m.checked ? 'yes' : 'no'].join(' | ')).join('\n')} /><Btn kind="quiet">Save field map</Btn></details></Act></div>
            <Act path={`/v1/grants/projects/${id}/forms/${f.id}`} method="PATCH" back={back} inline><Pick label="Status" name="status" options={o(['missing', 'draft', 'verified', 'signed_externally'])} required defaultValue={f.status} />
              <Pick label="Source" name="sourceId" options={srcOpts(p)} defaultValue={f.sourceId ?? ''} /><Pick label="Vault document" name="documentId" options={docOpts(p)} defaultValue={f.documentId ?? ''} /><Btn kind="quiet">Update</Btn></Act>
            <Act path={`/v1/grants/projects/${id}/forms/${f.id}`} method="DELETE" back={back} inline><Btn kind="quiet">Remove</Btn></Act></div>)) : <p className="muted">Record each official form by number and the version the notice requires.</p>}</div>
      <Act path={`/v1/grants/projects/${id}/forms`} back={back} className="panel"><h2>Add a form</h2>
        <Field label="Form title" name="title" required /><div className="grid g2"><Field label="Form number" name="formNumber" placeholder="SF-424" /><Field label="Required version" name="version" required /></div>
        <Field label="Signer" name="signer" /><p className="small muted">A form is marked verified only with its source and a verified document in the vault.</p><Btn>Add form</Btn></Act>
    </div>
  </>);
}

export function ReviewsRisks({ id, back, p }: { id: string; back: string; p: any }) {
  return (<>
    <div className="grid g2">
      <div className="panel"><h2>Review findings</h2>
        {p.reviews.length ? p.reviews.map((r: any) => (
          <div key={r.id} className="row"><div><b>{r.title}</b> <Tag gold={r.status === 'resolved'}>{human(r.status)}</Tag><Tag>{human(r.severity)}</Tag>
            <div className="small muted">{[r.criterion, r.location, r.owner && `owner ${r.owner}`, r.score != null && `score ${r.score} of ${r.maximum}`].filter(Boolean).join(' · ')}</div></div>
            {r.status !== 'resolved' ? <Act path={`/v1/grants/projects/${id}/reviews/${r.id}`} method="PATCH" back={back} inline><input type="hidden" name="status" value="resolved" /><Btn kind="quiet">Resolved</Btn></Act> : null}
            <Act path={`/v1/grants/projects/${id}/reviews/${r.id}`} method="DELETE" back={back} inline><Btn kind="quiet">Remove</Btn></Act></div>)) : <p className="muted">Record findings from a mock review against the scoring criteria. Blocking findings hold release.</p>}
        <p className="small muted">Findings are listed and resolved in priority order: blocking, then major, then minor.</p></div>
      <Act path={`/v1/grants/projects/${id}/reviews`} back={back} className="panel"><h2>Add a finding</h2>
        <Field label="Finding" name="title" required /><div className="grid g2"><Pick label="Severity" name="severity" options={o(['blocking', 'major', 'minor'])} required /><Field label="Owner" name="owner" /></div>
        <div className="grid g2"><Field label="Scoring criterion" name="criterion" /><Field label="Where in the application" name="location" /></div>
        <div className="grid g2"><Field label="Score" name="score:n" type="number" step="0.5" min={0} /><Field label="Rubric maximum" name="maximum:n" type="number" step="0.5" min={0.5} /></div><Btn>Add finding</Btn></Act>
    </div>
    <div className="grid g2">
      <div className="panel"><h2>Risks</h2>
        {p.risks.length ? p.risks.map((r: any) => (
          <div key={r.id} className="row"><div><b>{r.title}</b> <Tag gold={r.status !== 'open'}>{human(r.status)}</Tag><Tag>{human(r.category)}</Tag>
            <div className="small muted">likelihood {r.likelihood} · impact {r.impact}{r.owner ? ` · owner ${r.owner}` : ''}{r.dueOn ? ` · due ${r.dueOn}` : ''}</div>{r.trigger ? <div className="small muted">Trigger: {r.trigger}</div> : null}{r.mitigation ? <div className="small muted">Response: {r.mitigation}</div> : null}</div>
            <Act path={`/v1/grants/projects/${id}/risks/${r.id}`} method="PATCH" back={back} inline><Pick label="Status" name="status" options={o(['open', 'mitigated', 'accepted', 'closed'])} required defaultValue={r.status} /><Field label="Response" name="mitigation" defaultValue={r.mitigation ?? ''} /><Btn kind="quiet">Update</Btn></Act>
            <Act path={`/v1/grants/projects/${id}/risks/${r.id}`} method="DELETE" back={back} inline><Btn kind="quiet">Remove</Btn></Act></div>)) : <p className="muted">Open risks with high impact hold release.</p>}</div>
      <Act path={`/v1/grants/projects/${id}/risks`} back={back} className="panel"><h2>Add a risk</h2>
        <Field label="Risk" name="title" required /><div className="grid g3"><Pick label="Category" name="category" options={o(['legal', 'regulatory', 'funding', 'execution', 'structural', 'data', 'other'])} required />
          <Pick label="Likelihood" name="likelihood" options={o(['low', 'medium', 'high'])} required /><Pick label="Impact" name="impact" options={o(['low', 'medium', 'high'])} required /></div>
        <div className="grid g2"><Field label="Responsible role" name="owner" /><Field label="Due" name="dueOn" type="date" /></div><Field label="Trigger" name="trigger" /><Field label="Response" name="mitigation" /><Btn>Add risk</Btn></Act>
    </div>
  </>);
}

export function MeasuresPartners({ id, back, p }: { id: string; back: string; p: any }) {
  return (<>
    <div className="grid g2">
      <div className="panel"><h2>Performance measures</h2>
        {p.measures.length ? p.measures.map((m: any) => (
          <div key={m.id} className="row"><div><b>{m.title}</b> <Tag gold={m.status === 'verified'}>{human(m.status)}</Tag>
            <div className="small muted">{[m.baseline != null && `baseline ${m.baseline}`, m.target != null && `target ${m.target}`, m.actual != null && `actual ${m.actual}`].filter(Boolean).join(' · ')} {m.unit}{m.denominator ? ` of ${m.denominator}` : ''}{m.frequency ? ` · collected ${m.frequency}` : ''}{m.period ? ` · ${m.period}` : ''}{m.dueOn ? ` · due ${m.dueOn}` : ''}{m.owner ? ` · ${m.owner}` : ''}</div>{m.goal ? <div className="small muted">Goal: {m.goal}</div> : null}</div>
            <Act path={`/v1/grants/projects/${id}/measures/${m.id}`} method="PATCH" back={back} inline><Field label="Actual" name="actual:n" type="number" step="any" defaultValue={m.actual ?? ''} />
              <Pick label="Source" name="sourceId" options={srcOpts(p)} defaultValue={m.sourceId ?? ''} /><Pick label="Status" name="status" options={o(['planned', 'measured', 'verified'])} required defaultValue={m.status} /><Btn kind="quiet">Update</Btn></Act>
            <Act path={`/v1/grants/projects/${id}/measures/${m.id}`} method="DELETE" back={back} inline><Btn kind="quiet">Remove</Btn></Act></div>)) : <p className="muted">Record each measure the notice asks you to report, with its baseline and target.</p>}</div>
      <Act path={`/v1/grants/projects/${id}/measures`} back={back} className="panel"><h2>Add a measure</h2>
        <Field label="Funder priority or goal it serves" name="goal" /><div className="grid g2"><Field label="Measure" name="title" required /><Field label="Unit" name="unit" required /></div>
        <div className="grid g2"><Field label="Denominator" name="denominator" placeholder="Participants who complete training" /><Field label="Collection frequency" name="frequency" placeholder="Quarterly" /></div>
        <div className="grid g3"><Field label="Baseline" name="baseline:n" type="number" step="any" /><Field label="Target" name="target:n" type="number" step="any" /><Field label="Period" name="period" /></div>
        <div className="grid g2"><Field label="Due" name="dueOn" type="date" /><Field label="Owner" name="owner" /></div><Btn>Add measure</Btn></Act>
    </div>
    <div className="grid g2">
      <div className="panel"><h2>Partner commitments</h2>
        {p.partners.length ? p.partners.map((r: any) => (
          <div key={r.id} className="row"><div><b>{r.title}</b> <Tag gold={r.commitment === 'documented'}>{human(r.commitment)}</Tag>
            <div className="small muted">{[r.role, r.amountCents != null && money(r.amountCents), r.owner && `owner ${r.owner}`].filter(Boolean).join(' · ')}</div></div>
            <Act path={`/v1/grants/projects/${id}/partners/${r.id}`} method="PATCH" back={back} inline><Pick label="Commitment" name="commitment" options={o(['proposed', 'documented', 'withdrawn'])} required defaultValue={r.commitment} />
              <Pick label="Source" name="sourceId" options={srcOpts(p)} defaultValue={r.sourceId ?? ''} /><Btn kind="quiet">Update</Btn></Act>
            <Act path={`/v1/grants/projects/${id}/partners/${r.id}`} method="DELETE" back={back} inline><Btn kind="quiet">Remove</Btn></Act></div>)) : <p className="muted">A documented commitment needs its source, such as a signed letter. A withdrawn commitment holds release.</p>}</div>
      <Act path={`/v1/grants/projects/${id}/partners`} back={back} className="panel"><h2>Add a partner</h2>
        <Field label="Partner" name="title" required /><div className="grid g2"><Field label="Role" name="role" /><Field label="Committed amount in dollars" name="amountCents:c" type="number" step="0.01" min={0} /></div>
        <Field label="Owner" name="owner" /><Btn>Add partner</Btn></Act>
    </div>
  </>);
}

export function Reports({ id, back, p }: { id: string; back: string; p: any }) {
  return (
    <div className="grid g2">
      <div className="panel"><h2>Award reports</h2>
        {p.reports.length ? p.reports.map((r: any) => (
          <div key={r.id} className="row"><div><b>{r.title}</b> <Tag gold={r.status === 'accepted' || r.status === 'filed_externally'}>{human(r.status)}</Tag><Tag>{human(r.type)}</Tag>
            <div className="small muted">{[r.period, r.dueOn && `due ${r.dueOn}`, r.owner && `owner ${r.owner}`].filter(Boolean).join(' · ')}</div></div>
            <Act path={`/v1/grants/projects/${id}/reports/${r.id}`} method="PATCH" back={back} inline><Pick label="Status" name="status" options={o(['planned', 'draft', 'ready_for_review', 'filed_externally', 'accepted'])} required defaultValue={r.status} /><Btn kind="quiet">Update</Btn></Act>
            <Act path={`/v1/grants/projects/${id}/reports/${r.id}`} method="DELETE" back={back} inline><Btn kind="quiet">Remove</Btn></Act></div>)) : <p className="muted">List each report the award terms require. Due dates appear in the calendar file.</p>}</div>
      <Act path={`/v1/grants/projects/${id}/reports`} back={back} className="panel"><h2>Add a report</h2>
        <div className="grid g2"><Field label="Report" name="title" required /><Pick label="Type" name="type" options={o(['financial', 'performance', 'milestone', 'closeout', 'other'])} required /></div>
        <div className="grid g3"><Field label="Period" name="period" /><Field label="Due" name="dueOn" type="date" /><Field label="Owner" name="owner" /></div>
        <Pick label="Award document that requires it" name="sourceId" options={srcOpts(p)} /><Btn>Add report</Btn></Act>
    </div>
  );
}
