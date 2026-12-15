import { api } from '@/lib/api';
import { portalContext, people, type SP } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Stat, Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Check, Flash, Tag, Tabs, human } from '@/components/portal/Kit';

const KINDS = ['networking', 'grand_opening', 'ribbon_cutting', 'product_launch', 'seminar', 'workshop', 'webinar', 'training', 'conference', 'trade_show', 'community', 'member_appreciation', 'virtual_meeting', 'industry'];
const AUD: [string, string][] = [['network', 'All members'], ['industry', 'One industry'], ['city', 'One city'], ['followers', 'My followers'], ['attendees_of_past', 'People who came to my past events'], ['selected', 'Members I choose']];

export default async function PortalEvents({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/events');
  const tab = sp.tab ?? 'calendar';
  const back = `/portal/events?tab=${tab}`;
  if (sp.id) return <Manage id={sp.id} sp={sp} />;
  return (
    <>
      <Title sub="THE NET events and member-hosted events. Any active member can host, send instant invites and collect one-tap RSVPs.">Events</Title>
      <Flash sp={sp} />
      <Tabs base="/portal/events" current={tab} tabs={[['calendar', 'Calendar'], ['invites', 'My invites'], ['host', 'Host an event'], ['hosting', 'Events I host']]} />
      {tab === 'calendar' && <Calendar back={back} />}
      {tab === 'invites' && <Invites back={back} />}
      {tab === 'host' && (biz ? <Host back={back} bizId={biz.id} /> : <Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }}>Events are hosted by a member business.</Empty>)}
      {tab === 'hosting' && <Hosting />}
    </>
  );
}

async function Calendar({ back }: { back: string }) {
  const [all, mine] = await Promise.all([api<{ events: any[] }>('/v1/events?limit=60'), api<{ events: any[] }>('/v1/events?mine=true&limit=60')]);
  const mineIds = new Set(mine.ok ? mine.data.events.map(e => e.id) : []);
  if (!all.ok) return <ApiNotice error={all} />;
  if (!all.data.events.length) return <Empty title="No events are scheduled yet" />;
  return (
    <div className="panel">{all.data.events.map(e => {
      const d = dateParts(e.startsAt, e.timeZone);
      return (
        <div key={e.id} className="row">
          <div><b>{d.long} · {e.title}</b> <Tag>{human(e.kind)}</Tag><div className="small muted">{e.organizerName ?? ''} · {e.venueName ?? 'Online'} · {d.time}{e.spotsLeft != null ? ` · ${e.spotsLeft} spots left` : ''}{e.waitlisted ? ` · ${e.waitlisted} on the waitlist` : ''}</div>
            <a className="small" href={`/api/events/${e.id}/ics`}>Add to my calendar</a></div>
          {mineIds.has(e.id) ? <Tag gold>Signed up</Tag> : e.status === 'canceled' ? <Tag>Canceled</Tag>
            : <Act path={`/v1/events/${e.id}/register`} back={back}><input type="hidden" name="policyAccepted:b" value="true" /><input type="hidden" name="idempotencyKey" value={`web-${e.id}`} /><Btn>I’m in</Btn></Act>}
        </div>);
    })}</div>
  );
}

async function Invites({ back }: { back: string }) {
  const r = await api<{ invites: any[] }>('/v1/events/invites/mine');
  if (!r.ok) return <ApiNotice error={r} />;
  if (!r.data.invites.length) return <div className="panel"><p className="muted">No invites right now.</p></div>;
  return (
    <div className="panel">{r.data.invites.map(i => {
      const d = dateParts(i.startsAt, i.timeZone);
      return (
        <div key={i.id} className="row"><div><b>{i.title}</b> {i.response ? <Tag gold>{i.response === 'going' ? 'Going' : i.response === 'maybe' ? 'Maybe' : 'Can’t make it'}</Tag> : <Tag>Waiting for your answer</Tag>}
          <div className="small muted">{d.long} {d.time} · {i.venueName ?? 'Online'} · from {i.invitedBy ?? i.organizer}</div></div>
          {i.status === 'canceled' ? <Tag>Canceled</Tag> : <div className="btns">
            <Act path={`/v1/events/invites/${i.id}/respond`} back={back}><input type="hidden" name="response" value="going" /><Btn>I’m in</Btn></Act>
            <Act path={`/v1/events/invites/${i.id}/respond`} back={back}><input type="hidden" name="response" value="declined" /><Btn kind="quiet">Can’t make it</Btn></Act></div>}
        </div>);
    })}</div>
  );
}

function Host({ back, bizId }: { back: string; bizId: string }) {
  return (
    <Act path="/v1/events" back={back} next="/portal/events?id={id}" className="panel" bools={['photoPermission']}><h2>Host an event</h2><input type="hidden" name="organizerBusinessId" value={bizId} /><input type="hidden" name="timeZone" value="America/Chicago" />
      <div className="grid g2"><Field label="Title" name="title" required /><Pick label="Type" name="kind" options={KINDS.map(k => [k, human(k)] as [string, string])} required /></div>
      <Field label="Description" name="description" type="textarea" rows={4} />
      <div className="grid g3"><Field label="Starts, Central" name="startsAt:dt" type="datetime-local" required /><Field label="Ends, Central" name="endsAt:dt" type="datetime-local" required /><Field label="Capacity" name="capacity:n" type="number" min={1} /></div>
      <div className="grid g3"><Field label="Venue" name="venueName" /><Field label="Address" name="address" /><Field label="Online link" name="virtualUrl" type="url" placeholder="https://" /></div>
      <div className="grid g2"><Pick label="Who can come" name="guestEligibility" options={[['members_only', 'Members only'], ['members_and_guests', 'Members and guests'], ['public', 'Anyone']]} required defaultValue="members_and_guests" />
        <Pick label="Who can see it" name="visibility" options={[['members', 'Members'], ['public', 'The public site']]} required defaultValue="members" /></div>
      <Field label="Cancellation policy" name="cancellationPolicy" type="textarea" rows={2} /><Field label="Accessibility details" name="accessibility" />
      <p className="small muted">The event is saved as a draft. Publish it from the next screen, then send invites. Tickets are free; paid tickets stay off until payments are approved.</p><Btn>Save draft</Btn></Act>
  );
}

async function Hosting() {
  const r = await api<{ events: any[] }>('/v1/events?hosting=true&limit=60');
  if (!r.ok) return <ApiNotice error={r} />;
  return r.data.events.length ? <div className="panel">{r.data.events.map(e => (
    <div key={e.id} className="row"><div><a href={`/portal/events?id=${e.id}`}><b>{e.title}</b></a> <Tag gold>{human(e.status)}</Tag><div className="small muted">{dateParts(e.startsAt, e.timeZone).long} · {e.confirmed} registered</div></div></div>))}</div>
    : <div className="panel"><p className="muted">You aren’t hosting any upcoming events.</p></div>;
}

async function Manage({ id, sp }: { id: string; sp: { err?: string; ok?: string } }) {
  const r = await api<any>(`/v1/events/${id}`);
  if (!r.ok) return (<><Title>Event</Title><ApiNotice error={r} /></>);
  const e = r.data.event;
  const back = `/portal/events?id=${id}`;
  const [sum, att, ppl, ind] = await Promise.all([api<any>(`/v1/events/${id}/invites/summary`), api<any>(`/v1/events/${id}/attendees`), people(), api<{ industries: any[] }>('/v1/industries', { auth: false })]);
  const owner = sum.ok;
  const d = dateParts(e.startsAt, e.timeZone);
  return (
    <>
      <Title sub={`${d.long} ${d.time} · ${e.venueName ?? 'Online'} · ${human(e.status)}`}>{e.title}</Title>
      <Flash sp={sp} />
      {e.description ? <p>{e.description}</p> : null}
      {!owner ? (r.data.myInvite && !r.data.myInvite.response ? <div className="btns"><Act path={`/v1/events/invites/${r.data.myInvite.id}/respond`} back={back}><input type="hidden" name="response" value="going" /><Btn>I’m in</Btn></Act><Act path={`/v1/events/invites/${r.data.myInvite.id}/respond`} back={back}><input type="hidden" name="response" value="declined" /><Btn kind="quiet">Can’t make it</Btn></Act></div> : null)
        : (<>
          <div className="grid g4" style={{ marginBottom: 20 }}><Stat n={sum.data.invited} label="Invited" /><Stat n={sum.data.going} label="Going" gold /><Stat n={sum.data.declined} label="Can’t make it" /><Stat n={sum.data.noResponse} label="No answer yet" /></div>
          <div className="btns">{e.status === 'draft' ? <Act path={`/v1/events/${id}/publish`} back={back}><Btn>Publish</Btn></Act> : null}
            {att.ok && att.data.attendees.length ? <a className="btn btn-line" href={`/api/events/${id}/attendees`}>Download RSVP list, CSV</a> : null}
            {e.status === 'published' && sum.data.noResponse > 0 ? <Act path={`/v1/ecosystem/events/${id}/remind`} back={back}><Btn kind="line">Remind the {sum.data.noResponse} who have not answered</Btn></Act> : null}</div>
          {e.status === 'published' && sum.data.noResponse > 0 ? <p className="small muted">Reminders go to members' notifications. One a day, three per event at most.</p> : null}
          <div className="grid g2">
            <Act path={`/v1/events/${id}/invites`} back={back} className="panel"><h2>Send instant invites</h2><Pick label="Invite" name="audience" options={AUD} required />
              <div className="grid g2"><Field label="City, when inviting one city" name="city" /><Pick label="Industry, when inviting one industry" name="industryId:n" options={ind.ok ? ind.data.industries.filter((x: any) => !x.parentId).map((x: any) => [String(x.id), x.name] as [string, string]) : []} /></div>
              <label className="fld"><span>Members, when choosing members</span><select name="userIds:a" multiple size={6}>{ppl.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
              <Field label="Note, 280 characters at most" name="note" /><p className="small muted">Invites arrive in Notifications, Home, the feed and the calendar. Members who opted out of invites are skipped.</p><Btn>Send invites</Btn></Act>
            <div className="panel"><h2>RSVP list</h2>{!att.ok ? <ApiNotice error={att} /> : att.data.attendees.length ? att.data.attendees.map((a: any) => <div key={a.id} className="row small"><span>{a.name}{a.business ? `, ${a.business}` : ''}</span><Tag gold={a.status === 'confirmed'}>{human(a.status)}{a.waitlistPosition ? ` ${a.waitlistPosition}` : ''}</Tag></div>) : <p className="muted">No registrations yet.</p>}</div>
          </div>
          {e.status !== 'canceled' ? <Act path={`/v1/events/${id}/cancel`} back={back} className="panel"><h2>Cancel this event</h2><Field label="Reason, sent to everyone registered" name="reason" required /><Check label="Cancel the whole series" name="wholeSeries:b" /><Btn kind="quiet">Cancel event</Btn></Act> : null}
        </>)}
      <p className="small"><a href="/portal/events">All events</a></p>
    </>
  );
}
