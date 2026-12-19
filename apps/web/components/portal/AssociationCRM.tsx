import { randomUUID } from 'node:crypto';
import { api } from '@/lib/api';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Tag, human } from './Kit';
import { money } from '@/lib/format';

// RR-212 (V30 0068): the membership office CRM. Each record is read from the application, membership, dues and sponsorship records
// (nothing is copied), plus the office's own private notes and follow-ups. Members' own business CRMs are never shown here.
const root = '/v1/admin/office-crm', base = '/portal/admin?tab=office-crm';
const stages = ['all', 'submitted', 'under_review', 'approved', 'rejected', 'withdrawn', 'approved_unpaid', 'active', 'past_due', 'grace', 'suspended', 'canceled', 'expired', 'sponsor_only'];
const renewals = ['all', 'not_enrolled', 'complimentary', 'cancel_pending', 'unpaid', 'not_scheduled', 'overdue', 'due_soon', 'current', 'suspended', 'canceled', 'expired'];
const STAGE: Record<string, string> = { all: 'All', submitted: 'Applied', under_review: 'Under review', approved: 'Approved', rejected: 'Turned down', withdrawn: 'Withdrawn', approved_unpaid: 'Approved, not paid yet',
  active: 'Active member', past_due: 'Past due', grace: 'In grace period', suspended: 'Suspended', canceled: 'Canceled', expired: 'Expired', sponsor_only: 'Sponsor only' };
const RENEWAL: Record<string, string> = { all: 'All', not_enrolled: 'No membership', complimentary: 'Complimentary', cancel_pending: 'Cancels at period end', unpaid: 'Not paid yet', not_scheduled: 'No renewal date',
  overdue: 'Overdue', due_soon: 'Due in 30 days', current: 'Current', suspended: 'Suspended', canceled: 'Canceled', expired: 'Expired' };
const TASK: Record<string, string> = { open: 'Open', done: 'Done', cancelled: 'Canceled' };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Row = { businessId: string; name: string; city: string | null; region: string | null; applicationStatus: string | null; membershipStatus: string | null; directoryListed: boolean; paidThrough: string | null;
  renewalDate: string | null; renewalState: string | null; sponsorStatus: string | null; agreementStatus: string | null; sponsorEnd: string | null; stage: string; openTasks: number | null; nextFollowup: string | null };
type Detail = { record: Row; notes: { id: string; body: string; createdAt: string }[]; tasks: { id: string; title: string; status: string; dueOn: string; revision: number }[];
  testInvoices: { amountCents: number; currency: string; periodEnd: string; status: string; updatedAt: string; purpose: string; testMode: boolean }[]; moreNotes: boolean; moreTasks: boolean };
const off = (x?: string) => Math.max(0, Math.min(100000, Math.trunc(Number(x) || 0)));
const st = (x: string | null) => x ? STAGE[x] ?? human(x) : 'None';

function Summary({ x }: { x: Row }) {
  return <>
    <h3>{x.name} <Tag gold>{st(x.stage)}</Tag></h3>
    <p className="muted small">{[x.city, x.region].filter(Boolean).join(', ')}{[x.city, x.region].some(Boolean) ? '. ' : ''}{x.directoryListed ? 'Shows in the member directory.' : 'Not in the member directory.'}</p>
    <p>Application: {st(x.applicationStatus)}. Membership: {st(x.membershipStatus)}.</p>
    {x.renewalState ? <p>Renewal: <Tag>{RENEWAL[x.renewalState] ?? human(x.renewalState)}</Tag>{x.renewalDate ? ` Next renewal ${x.renewalDate}.` : ''}{x.paidThrough ? ` Paid through ${x.paidThrough}.` : ''}</p> : null}
    {x.openTasks !== null ? <p data-testid="office-followups">{x.openTasks === 1 ? '1 open follow-up' : `${x.openTasks} open follow-ups`}{x.nextFollowup ? `. Next due ${x.nextFollowup}` : ''}</p> : null}
    {x.sponsorStatus || x.agreementStatus ? <p>Sponsorship: {x.sponsorStatus ? human(x.sponsorStatus) : 'No application'}. Agreement: {x.agreementStatus ? human(x.agreementStatus) : 'none'}{x.sponsorEnd ? `. Ends ${x.sponsorEnd}` : ''}.</p> : null}
  </>;
}

export async function AssociationCRM({ id, q = '', stage = 'all', renewal = 'all', offset, notesOffset, tasksOffset, followup = 'all' }: { id?: string; q?: string; stage?: string; renewal?: string; offset?: string; notesOffset?: string; tasksOffset?: string; followup?: string }) {
  if (id && !uuid.test(id)) return <Empty title="That record does not exist">Go back to the membership office list.</Empty>;
  if (id) {
    const n = off(notesOffset), t = off(tasksOffset), back = `${base}&id=${id}&notesOffset=${n}&tasksOffset=${t}`, path = `${root}/${id}`;
    const r = await api<Detail>(`${path}?notesOffset=${n}&tasksOffset=${t}`);
    if (!r.ok) return <ApiNotice error={r} />;
    const d = r.data, x = d.record;
    return <div data-testid="office-record">
      <a className="btn btn-line" href={base}>Back to the list</a>
      <section className="panel"><Summary x={x} /><div className="btns"><a className="btn btn-line" href="/portal/admin?tab=applications">Applications</a><a className="btn btn-line" href={`/portal/admin?tab=membership&q=${encodeURIComponent(x.name)}`}>Membership controls</a>
        {x.sponsorStatus || x.agreementStatus ? <a className="btn btn-line" href="/portal/admin?tab=spotlight">Spotlight and sponsors</a> : null}</div></section>
      {x.renewalState ? <section className="panel" data-testid="office-payments"><h3>Recent dues payments</h3><p className="small muted">Card payments run in Stripe test mode, so these are test records, not money received.</p>
        {d.testInvoices.length ? d.testInvoices.map((i, k) => <p key={i.updatedAt + ':' + k}>{money(i.amountCents)}, {i.purpose === 'application' ? 'first dues at sign-up' : 'dues'}, {human(i.status)}, {i.periodEnd.slice(0, 10)}{i.testMode ? ' (test)' : ''}</p>) : <p className="muted">No payments recorded.</p>}</section> : null}
      <section className="panel"><h3>Office follow-ups</h3><p className="small muted">For the office only. Do not enter card numbers, passwords or private personal details.</p>
        <Act path={`${path}/tasks`} back={back} ok="officeTaskAdded"><input type="hidden" name="requestKey" value={randomUUID()} /><Field label="Follow-up" name="title" required /><Field label="Due date" name="dueOn" type="date" required /><Btn>Add follow-up</Btn></Act>
        {d.tasks.map(task => <div key={task.id} className="panel" data-testid="office-task"><strong>{task.title}</strong><p>Due {task.dueOn}. <Tag>{TASK[task.status] ?? human(task.status)}</Tag></p><div className="btns">
          {['open', 'done', 'cancelled'].filter(s => s !== task.status).map(s => <Act key={s} path={`${path}/tasks/${task.id}`} method="PATCH" back={back} inline><input type="hidden" name="status" value={s} /><input type="hidden" name="revision:n" value={task.revision} /><Btn kind="line">{s === 'open' ? 'Reopen' : s === 'done' ? 'Mark done' : 'Cancel'}</Btn></Act>)}</div></div>)}
        {!d.tasks.length ? <p className="muted">No follow-ups yet.</p> : null}
        <div className="btns">{t > 0 ? <a className="btn btn-line" href={`${base}&id=${id}&notesOffset=${n}&tasksOffset=${Math.max(0, t - 50)}`}>Earlier follow-ups</a> : null}{d.moreTasks ? <a className="btn btn-line" href={`${base}&id=${id}&notesOffset=${n}&tasksOffset=${t + 50}`}>More follow-ups</a> : null}</div></section>
      <section className="panel"><h3>Private office notes</h3><p className="small muted">Notes are encrypted and cannot be edited after they are saved.</p>
        <Act path={`${path}/notes`} back={back} ok="officeNoteSaved"><input type="hidden" name="requestKey" value={randomUUID()} /><Field label="Office note" name="body" type="textarea" required /><Btn>Save note</Btn></Act>
        {d.notes.map(note => <div className="panel" key={note.id} data-testid="office-note"><p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{note.body}</p><p className="small muted">{note.createdAt.slice(0, 10)}</p></div>)}
        {!d.notes.length ? <p className="muted">No notes yet.</p> : null}
        <div className="btns">{n > 0 ? <a className="btn btn-line" href={`${base}&id=${id}&tasksOffset=${t}&notesOffset=${Math.max(0, n - 50)}`}>Earlier notes</a> : null}{d.moreNotes ? <a className="btn btn-line" href={`${base}&id=${id}&tasksOffset=${t}&notesOffset=${n + 50}`}>More notes</a> : null}</div></section>
    </div>;
  }
  const s = stages.includes(stage) ? stage : 'all', rn = renewals.includes(renewal) ? renewal : 'all', o = off(offset);
  const query = new URLSearchParams({ q: q.slice(0, 120), stage: s, renewal: rn, followup: ['all', 'open', 'due'].includes(followup) ? followup : 'all' });
  const r = await api<{ records: Row[]; hasMore: boolean }>(`${root}?${query}&offset=${o}`);
  if (!r.ok) return <ApiNotice error={r} />;
  return <div data-testid="office-crm">
    <section className="panel"><h3>Membership office CRM</h3><p>Every business that applied, joined or sponsored, with where it stands. Application, membership, dues and sponsorship come straight from those records. Members' own customer lists are never shown here.</p>
      <form action="/portal/admin" method="GET"><input type="hidden" name="tab" value="office-crm" /><Field label="Business or city" name="q" defaultValue={q} />
        <div className="grid g2"><Pick required label="Membership stage" name="stage" options={stages.map(v => [v, STAGE[v] ?? human(v)] as [string, string])} defaultValue={s} /><Pick required label="Renewal" name="renewal" options={renewals.map(v => [v, RENEWAL[v] ?? human(v)] as [string, string])} defaultValue={rn} /></div>
        <Pick required label="Follow-ups" name="followup" options={[['all', 'All records'], ['open', 'Has open follow-ups'], ['due', 'Due today or overdue']]} defaultValue={query.get('followup') ?? 'all'} /><Btn>Search</Btn></form></section>
    {r.data.records.map(x => <section className="panel" key={x.businessId} data-testid="office-row"><Summary x={x} /><a className="btn btn-gold" href={`${base}&id=${x.businessId}`}>Open record</a></section>)}
    {!r.data.records.length ? <Empty title="No businesses match">Change the search or the filters.</Empty> : null}
    <div className="btns">{o > 0 ? <a className="btn btn-line" href={`${base}&${query}&offset=${Math.max(0, o - 50)}`}>Previous</a> : null}{r.data.hasMore ? <a className="btn btn-line" href={`${base}&${query}&offset=${o + 50}`}>Next</a> : null}</div>
  </div>;
}
