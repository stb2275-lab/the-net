import Link from 'next/link';
import { api } from '@/lib/api';
import { dateParts, plural } from '@/lib/format';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Tag, human } from '@/components/portal/Kit';

// RR-114 (C21-0286, 0292, 0299, 0301, 0302; matching member app R-119): appointments with CRM contacts, times in Central time.
export const MODES: [string, string][] = [['in_person', 'In person'], ['phone', 'Phone call'], ['video', 'Video call']];
const STATUS: Record<string, string> = { scheduled: 'Scheduled', held: 'Held', no_show: 'No-show', canceled: 'Canceled' };
const central = (iso: string) => { const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso));
  const o = Object.fromEntries(p.map(x => [x.type, x.value])); return `${o.year}-${o.month}-${o.day}T${o.hour}:${o.minute}`; };

/** One appointment row: when, where, status, calendar file, and while scheduled the edit form and the close buttons. */
export function AppointmentRow({ a, bizId, back, showContact }: { a: any; bizId: string; back: string; showContact?: boolean }) {
  const d = dateParts(a.startsAt);
  const base = `/v1/crm/${bizId}/appointments/${a.id}`;
  return (
    <div className="row" data-testid="appointment" style={{ alignItems: 'flex-start' }}>
      <div style={{ flex: 1 }}>
        <b>{a.title}</b> <Tag>{STATUS[a.status] ?? human(a.status)}</Tag>
        <div className="small muted">{d.full} at {d.time} Central · {a.durationMin} minutes · {MODES.find(m => m[0] === a.mode)?.[1]}{a.location ? ` · ${a.location}` : ''}
          {showContact ? <> · <Link href={`/portal/crm?contact=${a.contactId}`}>{a.contactName ?? 'Contact'}</Link></> : null}</div>
        {a.videoUrl ? <div className="small"><a href={a.videoUrl} rel="noopener noreferrer" target="_blank">Video link</a></div> : null}
        {a.notes ? <p className="small" style={{ whiteSpace: 'pre-wrap', margin: '4px 0' }}>{a.notes}</p> : null}
        {a.status === 'scheduled' ? <details><summary className="small">Edit</summary>
          <Act path={base} method="PATCH" back={back}>
            <div className="grid g2"><Field label="Title" name="title" defaultValue={a.title} required /><Field label="Date and time, Central" name="startsAt:dt" type="datetime-local" defaultValue={central(a.startsAt)} required /></div>
            <div className="grid g3"><Field label="Length in minutes" name="durationMin:n" type="number" min={5} max={480} defaultValue={a.durationMin} required /><Pick label="Appointment type" name="mode" required options={MODES} defaultValue={a.mode} />
              <Field label="Address or phone" name="location" defaultValue={a.location ?? ''} /></div>
            <Field label="Video link (https)" name="videoUrl" type="url" defaultValue={a.videoUrl ?? ''} />
            <Field label="Notes" name="notes" type="textarea" rows={2} defaultValue={a.notes ?? ''} />
            <Btn kind="line">Save changes</Btn>
          </Act></details> : null}
      </div>
      <div className="btns" style={{ flexDirection: 'column', alignItems: 'flex-end' }}>
        <a className="btn btn-quiet" href={`/api/crm-appointment/${bizId}/${a.id}`}>Calendar file</a>
        {a.status === 'scheduled' ? ([['held', 'Held'], ['no_show', 'No-show'], ['canceled', 'Canceled']] as const).map(([s, l]) =>
          <Act key={s} path={base} method="PATCH" back={back} inline><input type="hidden" name="status" value={s} /><Btn kind="quiet">Mark {l}</Btn></Act>) : null}
      </div>
    </div>
  );
}

/** The form for a new appointment with one contact. */
export function NewAppointment({ bizId, contactId, back }: { bizId: string; contactId: string; back: string }) {
  return (
    <Act path={`/v1/crm/${bizId}/appointments`} back={back} className="panel"><h3>New appointment</h3>
      <input type="hidden" name="contactId" value={contactId} />
      <div className="grid g2"><Field label="Title" name="title" required /><Field label="Date and time, Central" name="startsAt:dt" type="datetime-local" required /></div>
      <div className="grid g3"><Field label="Length in minutes" name="durationMin:n" type="number" min={5} max={480} defaultValue={30} required /><Pick label="Appointment type" name="mode" required options={MODES} defaultValue="in_person" />
        <Field label="Address or phone" name="location" /></div>
      <Field label="Video link (https)" name="videoUrl" type="url" />
      <Field label="Notes" name="notes" type="textarea" rows={2} />
      <div className="btns"><Btn>Add appointment</Btn></div>
    </Act>
  );
}

export async function AppointmentsTab({ bizId, when }: { bizId: string; when?: string }) {
  const w = when === 'past' ? 'past' : 'upcoming';
  const back = `/portal/crm?tab=appointments${w === 'past' ? '&when=past' : ''}`;
  const r = await api<{ appointments: any[] }>(`/v1/crm/${bizId}/appointments?when=${w}`);
  return (
    <div className="panel" data-testid="appointments-tab">
      <nav className="chips" style={{ marginBottom: 12 }}>
        <a className="chip" aria-current={w === 'upcoming' ? 'true' : undefined} href="/portal/crm?tab=appointments">Upcoming</a>
        <a className="chip" aria-current={w === 'past' ? 'true' : undefined} href="/portal/crm?tab=appointments&when=past">Past and closed</a>
      </nav>
      <p className="small muted">Times are Central. Add an appointment from a contact's page. Each change is logged on that contact's timeline.</p>
      {!r.ok ? <ApiNotice error={r} /> : r.data.appointments.length ? r.data.appointments.map(a => <AppointmentRow key={a.id} a={a} bizId={bizId} back={back} showContact />)
        : <Empty title={w === 'past' ? 'No past or closed appointments' : 'No upcoming appointments'} />}
    </div>
  );
}

/** What the signed-in member can already see about a contact who is a member. */
export async function MemberRecord({ bizId, contactId }: { bizId: string; contactId: string }) {
  const r = await api<any>(`/v1/crm/${bizId}/contacts/${contactId}/member-record`);
  if (!r.ok) return <ApiNotice error={r} />;
  const m = r.data;
  if (!m.linked) return null;
  return (
    <div className="panel" data-testid="member-record"><h3>Member record</h3>
      <p className="small"><b>Membership:</b> {m.membership === 'in_good_standing' ? 'In good standing' : 'Not in good standing'}</p>
      {m.duesGrace?.length ? <p className="small" data-testid="member-record-grace"><b>Dues:</b> {m.duesGrace.map((g: any) => `${g.business}: dues past due since ${dateParts(g.pastDueSince + 'T12:00:00').full}, grace period until ${dateParts(g.lastDay + 'T12:00:00').full}`).join('; ')}</p> : null}
      <p className="small"><b>Your events:</b> {m.events.length ? m.events.map((e: any) => `${e.title} (${dateParts(e.startsAt).full}, ${e.checkedInAt ? 'checked in' : human(e.status)})`).join('; ') : 'No sign-ups for your events.'}</p>
      <p className="small"><b>Feed posts:</b> {m.posts.count}{m.posts.recent.length ? ` · latest: ${m.posts.recent[0].excerpt}` : ''}</p>
      <p className="small"><b>Discussions:</b> {m.discussions.count} topics, {m.discussions.replies} replies{m.discussions.recent.length ? ` · latest: ${m.discussions.recent[0].title}` : ''}</p>
      <p className="small"><b>Communities:</b> {m.communities.length ? m.communities.map((c: any) => c.name).join(', ') : 'None'}</p>
      {m.classroom ? <p className="small" data-testid="member-record-classroom"><b>Classroom:</b> {plural(m.classroom.lessonsCompleted, 'lesson')} completed · {m.classroom.courses.length
        ? `courses completed: ${m.classroom.courses.map((c: any) => `${c.title ?? 'Course'} (${dateParts(c.completedAt).full}, certificate ${c.certificateNo})`).join('; ')}` : 'no courses completed yet'}</p> : null}
      <p className="small"><b>Storefront inquiries to you:</b> {m.inquiries.length ? m.inquiries.map((i: any) => `${i.listing ?? 'Listing'} (${human(i.kind)}, ${human(i.status)}, ${dateParts(i.createdAt).full})`).join('; ') : 'None'}</p>
    </div>
  );
}
