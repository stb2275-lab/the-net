import { api } from '@/lib/api';
import { portalContext, directory, type SP } from '@/lib/portal';
import { dateParts, money } from '@/lib/format';
import { Stat, Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Check, Flash, Tag, Tabs, human } from '@/components/portal/Kit';

const TABS: [string, string][] = [['applications', 'Applications'], ['courses', 'Course approvals'], ['eic', 'Economic Intelligence Center'], ['stats', 'Public statistics'], ['ledger', 'Revenue ledger'],
  ['agents', 'AI agents'], ['spotlight', 'Spotlight and sponsors'], ['contact', 'Contact messages'], ['branding', 'Branding'], ['chapters', 'Chapters and partners'], ['controls', 'Controls and audit']];
const LEDGER_CATS = ['dues', 'joining', 'events', 'sponsorship', 'advertising', 'courses', 'donations', 'other'];
const thisMonth = () => new Date().toISOString().slice(0, 7);
const Denied = () => <Empty title="Not available to your role">This section opens for administrators who hold the matching permission and have two-step sign-in turned on.</Empty>;
const guard = (r: { ok: boolean; status?: number }) => !r.ok && (r.status === 403 || r.status === 401);

export default async function Admin({ searchParams }: { searchParams: Promise<Awaited<SP> & { month?: string; feature?: string; status?: string }> }) {
  const sp = await searchParams;
  await portalContext('/portal/admin');
  const tab = sp.tab ?? 'applications';
  const back = `/portal/admin?tab=${tab}`;
  return (
    <>
      <Title sub="Administration for THE NET. Every action is permission checked on the server and written to the audit log.">Admin console</Title>
      <Flash sp={sp} />
      <Tabs base="/portal/admin" current={tab} tabs={TABS} />
      {tab === 'applications' && <Applications back={back} status={sp.status ?? 'submitted'} />}
      {tab === 'courses' && <Courses back={back} />}
      {tab === 'eic' && <Eic back={back} />}
      {tab === 'stats' && <Stats back={back} />}
      {tab === 'ledger' && <Ledger back={back} month={sp.month ?? thisMonth()} />}
      {tab === 'agents' && <Agents back={back} />}
      {tab === 'spotlight' && <Spotlight back={back} feature={sp.feature} />}
      {tab === 'contact' && <ContactInbox back={back} status={sp.status ?? 'new'} />}
      {tab === 'branding' && <Branding back={back} />}
      {tab === 'chapters' && <ChaptersAdmin back={back} />}
      {tab === 'controls' && <Controls back={back} />}
    </>
  );
}

async function Applications({ back, status }: { back: string; status: string }) {
  const r = await api<{ applications: any[] }>(`/v1/admin/applications?status=${status}`);
  if (guard(r)) return <Denied />;
  if (!r.ok) return <ApiNotice error={r} />;
  const here = `${back}&status=${status}`;
  return (
    <>
      <nav className="chips">{['submitted', 'under_review', 'approved', 'rejected'].map(s => <a key={s} className="chip" aria-current={s === status ? 'true' : undefined} href={`${back}&status=${s}`}>{human(s)}</a>)}</nav>
      {r.data.applications.length ? r.data.applications.map(a => (
        <div key={a.id} className="panel"><h3>{a.business.name} <Tag gold>{human(a.status)}</Tag></h3>
          <div className="small muted">{a.business.legalName ?? ''}{a.business.city ? ` · ${a.business.city}, ${a.business.region ?? ''}` : ''} · applied {dateParts(a.submittedAt).long} by {a.applicant.name}</div>
          {a.business.services ? <p className="small">{a.business.services}</p> : null}{a.business.website ? <a className="small" href={a.business.website} target="_blank" rel="noopener noreferrer">{a.business.website}</a> : null}
          {['submitted', 'under_review'].includes(a.status) ? <div className="btns">{(['approve', 'under_review', 'reject'] as const).map(d => (
            <Act key={d} path={`/v1/admin/applications/${a.id}/decision`} back={here}><input type="hidden" name="decision" value={d} /><input name="note" placeholder="Note to the applicant" aria-label="Decision note" /><Btn kind={d === 'approve' ? 'gold' : 'quiet'}>{d === 'under_review' ? 'Mark under review' : human(d)}</Btn></Act>))}</div> : null}
        </div>)) : <div className="panel"><p className="muted">No applications in this list.</p></div>}
    </>
  );
}

async function Courses({ back }: { back: string }) {
  const r = await api<{ courses: any[] }>('/v1/classroom/courses?pending=true');
  if (guard(r)) return <Denied />;
  if (!r.ok) return <ApiNotice error={r} />;
  return r.data.courses.length ? (<>{r.data.courses.map(c => (
    <div key={c.id} className="panel"><h3>{c.title} <Tag>{human(c.category)}</Tag></h3><div className="small muted">{c.instructor} · {c.lessons} lessons · {human(c.access)}</div><p className="small">{c.summary}</p>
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

async function Spotlight({ back, feature }: { back: string; feature?: string }) {
  const [apps, tiers, biz] = await Promise.all([api<{ applications: any[] }>('/v1/spotlight/sponsors/applications'), api<{ tiers: any[] }>('/v1/spotlight/sponsors/tiers'), directory(null)]);
  return (
    <>
      <div className="grid g2">
        <Act path="/v1/spotlight/features" back={back} next={`${back}&feature={id}`} className="panel"><h2>Spotlight of the Month</h2>
          <div className="grid g2"><Field label="Month" name="month" type="month" required /><Pick label="Featured member" name="businessId" options={biz} required /></div>
          <Field label="Headline" name="headline" required /><Field label="Story" name="story" type="textarea" rows={5} required /><Field label="Video link" name="videoUrl" type="url" placeholder="https://" /><Btn>Save draft feature</Btn></Act>
        <div className="panel"><h2>Publish</h2>{feature ? <><p className="small">The draft feature is saved. Publishing puts it on the public Spotlight page.</p>
          <Act path={`/v1/spotlight/features/${feature}/publish`} back={back}><input type="hidden" name="publish:b" value="true" /><Btn>Publish this feature</Btn></Act></> : <p className="muted">Save a draft feature first. The member must have consented in their interview.</p>}
          <h3 style={{ marginTop: 16 }}>Monthly pairings</h3><Act path="/v1/spotlight/pairings/generate" back={back}><Field label="Month" name="month" type="month" required /><Btn kind="line">Generate pairings</Btn></Act></div>
      </div>
      <div className="grid g2">
        <div className="panel"><h2>Sponsor applications</h2>{guard(apps) ? <p className="muted">Needs the sponsor manager role.</p> : !apps.ok ? <ApiNotice error={apps} /> : apps.data.applications.length ? apps.data.applications.map(a => (
          <div key={a.id} className="row" style={{ display: 'block' }}><b>{a.business}</b> <Tag gold>{a.tier}</Tag> <Tag>{human(a.status)}</Tag>{a.message ? <p className="small">{a.message}</p> : null}
            {a.status === 'pending' || a.status === 'approved' ? <Act path={`/v1/spotlight/sponsors/applications/${a.id}/decision`} back={back}><div className="grid g3">
              <Pick label="Decision" name="decision" options={a.status === 'pending' ? [['approved', 'Approve'], ['declined', 'Decline']] : [['ended', 'End sponsorship']]} required /><Field label="Starts on" name="startsOn" type="date" /><Field label="Ends on" name="endsOn" type="date" /></div><Field label="Note" name="note" required /><Btn kind="line">Record decision</Btn></Act> : null}</div>))
          : <p className="muted">No sponsor applications.</p>}</div>
        <Act path="/v1/spotlight/sponsors/tiers" back={back} className="panel"><h2>Sponsor tiers</h2>{tiers.ok ? tiers.data.tiers.map((t: any) => <div key={t.id} className="row small"><span>{t.name}</span><span>{t.priceCents != null ? `${money(t.priceCents)} per ${t.interval}` : 'Price on request'}</span></div>) : null}
          <div className="grid g3" style={{ marginTop: 12 }}><Field label="Key" name="key" placeholder="gold" required /><Field label="Name" name="name" required /><Field label="Rank" name="rank:n" type="number" /></div>
          <div className="grid g2"><Field label="Price in dollars" name="priceCents:c" type="number" step="0.01" min={0} /><Pick label="Billed per" name="interval" options={['month', 'quarter', 'year', 'event']} /></div>
          <Field label="Benefits, separated by commas" name="benefits:a" /><p className="small muted">No payment is taken. Sponsor billing stays off until merchant terms are approved.</p><Btn kind="line">Add tier</Btn></Act>
      </div>
    </>
  );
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
  const r = await api<{ messages: any[] }>(`/v1/club/contact?status=${status}`);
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
          <Act path={`/v1/club/contact/${m.id}`} back={here}><div className="grid g3"><Field label="Staff note" name="staffNote" />
            <Pick label="Mark as" name="status" required options={[['handled', 'Handled'], ['spam', 'Spam'], ['new', 'New']]} /><div style={{ alignSelf: 'end' }}><Btn kind="line">Save</Btn></div></div></Act>
        </div>)) : <Empty title="No messages here" />}
    </>
  );
}

async function Branding({ back }: { back: string }) {
  const r = await api<{ versions: any[] }>('/v1/club/branding/versions');
  if (guard(r)) return <Denied />;
  if (!r.ok) return <ApiNotice error={r} />;
  const live = r.data.versions.find(v => v.live);
  const Sw = ({ c }: { c: Record<string, string> }) => <span className="swatches">{(['dark', 'accent', 'light', 'ink'] as const).map(k => <span key={k} title={`${k} ${c[k]}`} style={{ background: c[k] }} />)}</span>;
  return (
    <>
      <div className="panel"><h2>Live brand</h2>
        <p>{live ? <>Version {live.version}, {live.brandName}, {human(live.preset)} <Sw c={live.colors} /></> : 'The club default: black emerald, champagne gold and ivory, with Cormorant Garamond headings.'}</p>
        {live ? <Act path="/v1/club/branding/reset" back={back}><Btn kind="quiet">Return to the club default</Btn></Act> : null}</div>
      <div className="grid g2">
        <Act path="/v1/club/branding/versions" back={back} className="panel"><h2>Save a new version</h2>
          <p className="small muted">Start from a preset and change any color. Colors are checked for readable contrast before they can be saved. Saving does not change the site until you make the version live.</p>
          <Pick label="Start from" name="preset" required options={[['club', 'THE NET club (emerald and gold)'], ['spotlight', 'Spotlight Network (navy and gold)']]} />
          <div className="grid g2"><Field label="Brand name" name="brandName" /><Field label="Tagline" name="tagline" /></div>
          <div className="grid g4"><Field label="Dark" name="colors.dark" placeholder="#04140f" /><Field label="Accent" name="colors.accent" placeholder="#c9a96e" /><Field label="Light" name="colors.light" placeholder="#f6f1e7" /><Field label="Text" name="colors.ink" placeholder="#15201b" /></div>
          <div className="grid g2"><Pick label="Heading font" name="headingFont" options={[['Cormorant Garamond', 'Cormorant Garamond'], ['Inter', 'Inter'], ['Georgia', 'Georgia']]} /><Pick label="Body font" name="bodyFont" options={[['Inter', 'Inter'], ['Georgia', 'Georgia'], ['system', 'Device default']]} /></div>
          <Btn>Save version</Btn></Act>
        <div className="panel"><h2>Versions</h2>
          {r.data.versions.length ? r.data.versions.map(v => (
            <div key={v.id} className="row"><div><b>Version {v.version}</b> {v.live ? <Tag gold>Live</Tag> : null} <Sw c={v.colors} /><div className="small muted">{v.brandName} · {v.headingFont} and {v.bodyFont} · saved {dateParts(v.createdAt).long} by {v.createdBy}</div></div>
              {!v.live ? <Act path={`/v1/club/branding/versions/${v.id}/live`} back={back}><Btn kind="line">{live && v.version < live.version ? 'Roll back to this' : 'Make live'}</Btn></Act> : null}</div>
          )) : <p className="muted">No versions saved yet.</p>}
          <p className="small muted">A custom domain and branded sign-in emails need the hosted platform and are not part of this setting.</p></div>
      </div>
    </>
  );
}

async function ChaptersAdmin({ back }: { back: string }) {
  const [ch, ps, ppl] = await Promise.all([api<{ chapters: any[] }>('/v1/club/chapters'), api<{ partnerships: any[] }>('/v1/club/partnerships'), import('@/lib/portal').then(m => m.people())]);
  if (!ch.ok) return <ApiNotice error={ch} />;
  const SCOPE: [string, string][] = [['events', 'Shared events'], ['referrals', 'Cross referrals'], ['directory_listing', 'Listing in each other\'s directory'], ['spotlight', 'Spotlight features'], ['sponsors', 'Shared sponsors']];
  return (
    <>
      <div className="grid g2">
        <div className="panel"><h2>Chapters</h2>
          {ch.data.chapters.length ? ch.data.chapters.map(c => (
            <div key={c.id} className="row"><div><b>{c.name}</b> <Tag>{human(c.status)}</Tag><div className="small muted">{[c.city, c.region].filter(Boolean).join(', ')} · {c.members} businesses{c.lead ? ` · lead ${c.lead}` : ''}</div></div>
              <Act path={`/v1/club/chapters/${c.id}`} back={back}><select name="status" defaultValue={c.status} aria-label="Status">{['forming', 'active', 'paused', 'closed'].map(s => <option key={s} value={s}>{human(s)}</option>)}</select> <Btn kind="quiet">Update</Btn></Act></div>
          )) : <p className="muted">No chapters yet.</p>}</div>
        <Act path="/v1/club/chapters" back={back} className="panel"><h2>Open a chapter</h2>
          <Field label="Chapter name" name="name" required /><div className="grid g2"><Field label="City" name="city" /><Field label="Region or state" name="region" /></div>
          <Field label="When it meets" name="meets" placeholder="Second Tuesday, 7:30 AM" /><Pick label="Chapter lead" name="leadUserId" options={ppl} /><Btn>Open chapter</Btn></Act>
      </div>
      <div className="grid g2">
        <div className="panel"><h2>Partner associations</h2>
          {!ps.ok ? <ApiNotice error={ps} /> : ps.data.partnerships.length ? ps.data.partnerships.map(p => (
            <div key={p.id} className="row"><div><b>{p.partner.name}</b> <Tag gold={p.status === 'active'}>{human(p.status)}</Tag><div className="small muted">{p.incoming ? 'Proposed to us' : 'Proposed by us'} · {p.scope.map((x: string) => SCOPE.find(s => s[0] === x)?.[1] ?? x).join(', ')}</div>{p.message ? <p className="small">{p.message}</p> : null}</div>
              <div className="btns">{p.status === 'proposed' && p.incoming ? <><Act path={`/v1/club/partnerships/${p.id}`} back={back}><input type="hidden" name="action" value="accept" /><Btn>Accept</Btn></Act>
                <Act path={`/v1/club/partnerships/${p.id}`} back={back}><input type="hidden" name="action" value="decline" /><Btn kind="quiet">Decline</Btn></Act></> : null}
                {['proposed', 'active'].includes(p.status) && !(p.status === 'proposed' && p.incoming) ? <Act path={`/v1/club/partnerships/${p.id}`} back={back}><input type="hidden" name="action" value="end" /><Btn kind="quiet">{p.status === 'active' ? 'End partnership' : 'Withdraw'}</Btn></Act> : null}</div></div>
          )) : <p className="muted">No partner associations yet.</p>}</div>
        <Act path="/v1/club/partnerships" back={back} className="panel"><h2>Propose a partnership</h2>
          <p className="small muted">The other association's administrator accepts or declines. Nothing is shared until both sides agree.</p>
          <Field label="The other association's address name (slug)" name="toSlug" required />
          <div className="checks">{SCOPE.map(([k, l]) => <label key={k} className="small chk"><input type="checkbox" name="scope:a" value={k} /> {l}</label>)}</div>
          <Field label="Message" name="message" type="textarea" rows={3} /><Btn>Send proposal</Btn></Act>
      </div>
    </>
  );
}
