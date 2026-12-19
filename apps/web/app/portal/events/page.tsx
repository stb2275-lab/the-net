import { randomUUID } from 'node:crypto';
import { api } from '@/lib/api';
import { LaunchRequests } from '@/components/portal/LaunchRequests';
import { EventRecap } from '@/components/portal/EventRecap';
import { portalContext, people, directory, type SP } from '@/lib/portal';
import { dateParts, dots, eventPlace } from '@/lib/format';
import { Stat, Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Check, Flash, Tag, StatusTag, Tabs, human } from '@/components/portal/Kit';
import Link from 'next/link';
import { EventCalendar } from './calendar';
import { InviteAudience } from '@/components/portal/InviteAudience';

const KINDS = ['networking', 'grand_opening', 'ribbon_cutting', 'anniversary', 'product_launch', 'seminar', 'workshop', 'webinar', 'training', 'conference', 'trade_show', 'community', 'member_appreciation', 'virtual_meeting', 'industry'];
const AUD: [string, string][] = [['network', 'All members'], ['industry', 'One industry'], ['city', 'One city'], ['followers', 'My followers'], ['attendees_of_past', 'People who came to my past events'], ['selected', 'Members I choose']];

export default async function PortalEvents({ searchParams }: { searchParams: Promise<Awaited<SP> & { view?: string; date?: string; mine?: string }> }) {
  const sp = await searchParams;
  const { biz, me } = await portalContext('/portal/events');
  // THE NET's staff post THE NET's own events (with sign-up) from the same form; the API checks the events office permission.
  const office = (me.adminRoles ?? []).length > 0;
  const tab = sp.tab ?? 'calendar';
  const back = `/portal/events?tab=${tab}`;
  if (sp.id) return <Manage id={sp.id} sp={sp} bizId={biz?.id ?? null} />;
  return (
    <>
      <Title sub="Members put on events together. Post your event, invite members, bring other members in as co-hosts, and get on each other's stages. To attend a member's event, contact the host.">Events</Title>
      <Flash sp={sp} />
      <Tabs base="/portal/events" current={tab} tabs={[['calendar', 'Calendar'], ['invites', 'My invites'], ['host', 'Post an event'], ['hosting', 'Events I host'], ['partner', 'Co-hosting'], ['launches', 'Business launches']]} />
      {tab === 'calendar' && <nav className="chips" aria-label="Calendar view" style={{ marginTop: 12 }}>{[['list', 'List'], ['day', 'Day'], ['week', 'Week'], ['month', 'Month']].map(([v, l]) => (
        <Link key={v} className="chip" aria-current={(sp.view ?? 'list') === v ? 'true' : undefined} href={`/portal/events?tab=calendar&view=${v}${sp.date ? `&date=${sp.date}` : ''}`}>{l}</Link>))}</nav>}
      {tab === 'calendar' && (['day', 'week', 'month'].includes(sp.view ?? '') ? <EventCalendar view={sp.view as 'day' | 'week' | 'month'} date={sp.date} mine={sp.mine} /> : <Calendar back={back} />)}
      {tab === 'invites' && <Invites back={back} />}
      {tab === 'host' && (biz ? <Host back={back} bizId={biz.id} office={office} /> : <Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }}>Events are hosted by a member business.</Empty>)}
      {tab === 'hosting' && <Hosting />}
      {tab === 'launches' && <LaunchRequests businessId={biz && ['owner', 'manager'].includes(biz.role) ? biz.id : undefined} back={back} offset={Math.max(0, Math.min(100000, Math.trunc(Number((sp as { offset?: string }).offset) || 0)))} />}
      {tab === 'partner' && (biz ? <OnMySite bizId={biz.id} back={back} /> : <Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }}>Co-hosts are member businesses that put on an event together and share it with their own customers and followers.</Empty>)}
    </>
  );
}

async function Calendar({ back }: { back: string }) {
  // The list covers the next 60 days in full; later events are in the month view.
  const until = new Date(Date.now() + 60 * 864e5).toISOString();
  const all = await api<{ events: any[] }>(`/v1/events?limit=500&to=${encodeURIComponent(until)}`);
  const mine = await api<{ events: any[] }>(`/v1/events?mine=true&limit=500&to=${encodeURIComponent(until)}`);
  const myReg = new Map<string, string>(mine.ok ? mine.data.events.map(e => [e.id, e.myRegistrationId]) : []);
  const mineIds = new Set(myReg.keys());
  if (!all.ok) return <ApiNotice error={all} />;
  if (!all.data.events.length) return <Empty title="No events are scheduled yet" />;
  return (
    <div className="panel">{all.data.events.map(e => {
      const d = dateParts(e.startsAt, e.timeZone);
      return (
        <div key={e.id} className="row">
          <div><b>{d.long} · {e.title}</b> <Tag>{human(e.kind)}</Tag><div className="small muted">{dots(e.organizerName, eventPlace(e), d.time)}{e.spotsLeft != null ? ` · ${e.spotsLeft} spots left` : ''}{e.waitlisted ? ` · ${e.waitlisted} on the waitlist` : ''}</div>
            <a className="small" href={`/api/events/${e.id}/ics`}>Add to my calendar</a></div>
          {mineIds.has(e.id) ? <div style={{ textAlign: 'right' }}><Tag gold>Signed up</Tag> <a className="small" href={`/events/${e.id}#ticket`}>My ticket</a>{myReg.get(e.id) ? <Act path={`/v1/events/registrations/${myReg.get(e.id)}/cancel`} back={back}><Btn kind="line">Cancel</Btn></Act> : null}</div> : e.status === 'canceled' ? <Tag>Canceled</Tag>
            : e.networkEvent ? <a className="btn btn-gold" href={`/events/${e.id}`}>Register</a> : <a className="btn btn-line" href={`/events/${e.id}#host`} data-testid="contact-host-link">Contact the host</a>}
        </div>);
    })}<p className="small muted">This list shows the next 60 days. Later events are in the <a href="/portal/events?tab=calendar&view=month">month view</a>.</p></div>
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
          <div className="small muted">{dots(`${d.long} ${d.time}`, eventPlace(i), `from ${i.invitedBy ?? i.organizer}`)}</div></div>
          {!i.networkEvent && i.status !== 'canceled' ? <div className="small" data-testid="invite-contact-host">To attend, contact the host. <Link href={`/events/${i.eventId}`}>See how to reach {i.organizer}</Link>.</div> : null}
          {i.status === 'canceled' ? <Tag>Canceled</Tag> : <div className="btns">
            <Act path={`/v1/events/invites/${i.id}/respond`} back={back}><input type="hidden" name="response" value="going" />{i.networkEvent ? <Check label="The host may follow up with me after the event (shares my name and email with the host)." name="followupConsent:b" /> : null}<Btn>I’m in</Btn></Act>
            <Act path={`/v1/events/invites/${i.id}/respond`} back={back}><input type="hidden" name="response" value="declined" /><Btn kind="quiet">Can’t make it</Btn></Act></div>}
        </div>);
    })}</div>
  );
}

function Host({ back, bizId, office }: { back: string; bizId: string; office: boolean }) {
  return (
    <><HowHosting />
    <Act path="/v1/events" back={back} next="/portal/events?id={id}" className="panel" bools={['photoPermission']}><h2>Step 1. Post your event</h2><input type="hidden" name="organizerBusinessId" value={bizId} /><input type="hidden" name="timeZone" value="America/Chicago" />
      {office ? <><Pick label="Who is putting it on" name="networkEvent:b" required defaultValue="true" options={[['true', "THE NET (people sign up on THE NET)"], ['false', 'My business (a member event: people contact me to attend)']]} />
        <p className="small muted" data-testid="network-event-help">THE NET events have sign-up, a door list and follow-up. Member events are announcements: people contact the host to attend. Seats, who can come and the cancellation policy below apply to THE NET events only.</p></> : null}
      <div className="grid g2"><Field label="Title" name="title" required /><Pick label="Type" name="kind" options={KINDS.map(k => [k, human(k)] as [string, string])} required /></div>
      <Field label="Description" name="description" type="textarea" rows={4} />
      <div className="grid g3"><Field label="Starts, Central" name="startsAt:dt" type="datetime-local" required /><Field label="Ends, Central" name="endsAt:dt" type="datetime-local" required />{office ? <Field label="Seats, THE NET events" name="capacity:n" type="number" min={1} /> : null}</div>
      <div className="grid g3"><Field label="Venue" name="venueName" /><Field label="Address" name="address" /><Field label="Online link" name="virtualUrl" type="url" placeholder="https://" /></div>
      <div className="grid g2">{office ? <Pick label="Who can come, THE NET events" name="guestEligibility" options={[['members_only', 'Members only'], ['members_and_guests', 'Members and guests'], ['public', 'Anyone']]} required defaultValue="members_and_guests" /> : null}
        <Pick label="Who can see it" name="visibility" options={[['members', 'Members'], ['public', 'The public site']]} required defaultValue="members" /></div>
      <WhoHelp member={!office} />
      {office ? <Field label="Cancellation policy, THE NET events" name="cancellationPolicy" type="textarea" rows={2} /> : null}<Field label="Accessibility details" name="accessibility" />
      <p className="small muted">{office ? 'The event is saved as a draft that only you can see. The next screen walks you through publishing, inviting and co-hosts, and for THE NET events the door list and follow-up.' : 'The event is saved as a draft that only you can see. Next you publish it, invite members and bring in co-hosts. THE NET does not sign anyone up for a member event: people who want to come contact you, using the contact details on your business card and page.'}</p><Btn>Save draft</Btn></Act></>
  );
}

// RR-184 (Steven, Dec 19): a member event is for collaboration. Members announce it, invite each other and co-host it; people who want
// to come contact the host. Shown before the form and, with each step's progress, on the event's own screen.
const MEMBER_STEPS: [string, string][] = [
  ['Post it', 'Name it, pick the date and the place or online link, and say who can see it. It saves as a draft only you see, then you publish it. Events on the public website go live after THE NET approves them.'],
  ['Partner with members', 'Bring other member businesses in as co-hosts. Each co-host accepts on its Events screen under Co-hosting, is named on the event page, and gets its own links to share with its customers and followers. Get on each other\'s stages.'],
  ['Invite members', 'Invite all members, one city, one industry, your followers or members you pick. Each one sees the event with your contact details and can tell you I\'m in or Can\'t make it.'],
  ['Share it', 'The event shows on the events calendar, your page and the feed. Share the link anywhere you like.'],
  ['People contact you', 'THE NET does not sign anyone up for a member event. The event page says To attend, contact the host, with the phone, email and socials on your business card. You handle the rest your own way.'],
];
// THE NET's own events keep sign-up, the door list and follow-up.
const STEPS: [string, string][] = [
  ['Create', 'Name it, pick the date, the place or online link, and who can come. It saves as a draft only you see.'],
  ['Publish', 'Members-only events go live at once. Events on the public website go live after an administrator approves them.'],
  ['Invite', 'Invite all members, one city, one industry, your followers, past attendees or members you pick. They answer I’m in or Can’t make it, and I’m in registers them. Remind the ones who have not answered.'],
  ['Partner with other members', 'Invite other member businesses to partner on the event. A partner accepts on its Events screen under Partner events, then gets its own links to share with its customers and followers (plus an embed for its website when the event is public). Everyone who signs up through a partner link lands on your one list, you see how many each partner brought, and a member who registers through a partner link can agree to let that partner follow up too.'],
  ['Check in', 'On the day, open the door list and tap Check in next to each person as they arrive. Phone app hosts can scan tickets instead.'],
  ['Follow up', 'After the event, everyone who came and agreed to follow-up is in your CRM with Registered and Attended on their record. Open each one from the follow-up list.'],
];
function HowHosting() {
  return (
    <div className="panel" data-testid="how-hosting"><h2>How member events work</h2>
      <p className="small">THE NET is about members working together and getting on each other's stages. Put on an event with other members, invite the network, and let people reach you directly.</p>
      <ol style={{ margin: 0, paddingLeft: 20 }}>{MEMBER_STEPS.map(([t, d]) => <li key={t} style={{ marginBottom: 6 }}><b>{t}.</b> {d}</li>)}</ol>
    </div>
  );
}
function MemberSteps({ e, sum, partners }: { e: any; sum: any; partners: { approved: number; invited: number } }) {
  const live = e.status === 'published' || e.status === 'completed';
  const over = live && Date.parse(e.endsAt ?? e.startsAt) <= Date.now();
  const rows: [string, boolean, React.ReactNode][] = [
    ['Post it', live, e.status === 'draft' ? 'Not published yet. Press Publish below when the details are right.' : e.status === 'pending_approval' ? 'Waiting for THE NET to approve it for the public website.' : e.status === 'canceled' ? 'This event was canceled.' : over ? 'Ended. It stays on the events calendar and your page as a past event.' : 'Live. Members can see it on the events calendar, your page and the feed.'],
    ['Partner with members', partners.approved > 0, partners.approved || partners.invited ? <>{partners.approved} co-host{partners.approved === 1 ? '' : 's'} on board{partners.invited ? `, ${partners.invited} invited and not answered yet` : ''}. <a href="#partners">See co-hosts</a>.</> : over ? 'No co-hosts on this event.' : <><a href="#partners">Invite a member business to co-host</a> and share the stage.</>],
    ['Invite members', sum.invited > 0, sum.invited > 0 ? `${sum.invited} invited, ${sum.going} said I'm in, ${sum.noResponse} not answered yet.` : over ? 'Invites are closed because the event has ended.' : live ? <><a href="#invite">Send invites</a> to members.</> : 'You can send invites once it is published.'],
    ['Share it', live, live ? <>Share the event link: <code>{`/events/${e.id}`}</code></> : 'Share the link once it is published.'],
    ['People contact you', true, <>The event page says To attend, contact the host. Keep your phone, email and socials current on <Link href="/portal/card">your business card</Link>.</>],
  ];
  return (
    <div className="panel" data-testid="member-steps"><h2>Your event, step by step</h2>
      <ol style={{ margin: 0, paddingLeft: 20 }}>{rows.map(([t, done, d]) => (
        <li key={t} data-testid={`mstep-${t.toLowerCase().replace(/[^a-z]+/g, '-')}`} data-done={done ? 'yes' : 'no'} style={{ marginBottom: 6 }}><b>{t}</b> {done ? <Tag gold>Done</Tag> : null} <span className="small">{d}</span></li>))}</ol>
    </div>
  );
}
function HostSteps({ e, sum, att, partners }: { e: any; sum: any; att: any[]; partners: { approved: number; invited: number; regs: number } }) {
  const now = Date.now(); const started = Date.parse(e.startsAt) <= now; const ended = Date.parse(e.endsAt ?? e.startsAt) <= now;
  const confirmed = att.filter(a => a.status === 'confirmed'); const inn = confirmed.filter(a => a.checkedInAt);
  const follow = inn.filter(a => a.followupConsent);
  const live = e.status === 'published' || e.status === 'completed';
  const rows: [string, boolean, React.ReactNode][] = [
    ['Create', true, 'Your event is saved.'],
    ['Publish', live, e.status === 'draft' ? 'Not published yet. Press Publish below when the details are right.' : e.status === 'pending_approval' ? 'Waiting for an administrator to approve it for the public website.' : e.status === 'canceled' ? 'This event was canceled.' : ended && live ? 'Ended. Sign-up is closed.' : 'Live. Members can see it and register.'],
    ['Invite', sum.invited > 0, sum.invited > 0 ? `${sum.invited} invited, ${sum.going} going, ${sum.noResponse} not answered yet. ${confirmed.length} registered in all.` : ended && live ? 'Invites are closed because the event has ended.' : live ? <><a href="#invite">Send invites</a> to fill the room.</> : 'You can send invites once it is published.'],
    ['Partner with other members', partners.approved > 0, partners.approved || partners.invited ? <>{partners.approved} partner{partners.approved === 1 ? '' : 's'} on board{partners.invited ? `, ${partners.invited} invited and not answered yet` : ''}, {partners.regs} registered through partner links. <a href="#partners">See partners</a>.</> : ended && live ? 'No partner businesses on this event.' : <>Optional. <a href="#partners">Invite a member business</a> to share the event with its own customers.</>],
    ['Check in', inn.length > 0, started ? <>{inn.length} of {confirmed.length} checked in. <a href="#door">Open the door list</a>.</> : <>On the day, open the <a href="#door">door list</a> and tap Check in as people arrive.</>],
    ['Follow up', ended && follow.length > 0, ended ? (follow.length ? <>{follow.length} who came agreed to follow-up. <a href="#follow-up">Open them in your CRM</a>.</> : 'Nobody who came agreed to follow-up.') : 'After the event, the people who came and agreed to follow-up are listed here with their CRM records.'],
  ];
  return (
    <div className="panel" data-testid="host-steps"><h2>Your event, step by step</h2>
      <ol style={{ margin: 0, paddingLeft: 20 }}>{rows.map(([t, done, d]) => (
        <li key={t} data-testid={`step-${t.split(' ')[0].toLowerCase()}-${t.split(' ')[1]?.toLowerCase() ?? ''}`.replace(/-$/, '')} data-done={done ? 'yes' : 'no'} style={{ marginBottom: 6 }}><b>{t}</b> {done ? <Tag gold>Done</Tag> : null} <span className="small">{d}</span></li>))}</ol>
    </div>
  );
}
function DoorList({ id, att, back }: { id: string; att: any[]; back: string }) {
  const confirmed = att.filter(a => a.status === 'confirmed');
  return (
    <div className="panel" id="door" data-testid="door-list"><h2>Door list</h2>
      <p className="small muted">Tap Check in as each person arrives. Checking someone in twice changes nothing.</p>
      {confirmed.length ? confirmed.map(a => (
        <div key={a.id} className="row small" data-testid="door-row"><span>{a.name ?? 'Guest'}{a.business ? `, ${a.business}` : ''}{a.quantity > 1 ? ` (${a.quantity} seats)` : ''}</span>
          {a.checkedInAt ? <Tag gold>Checked in {dateParts(a.checkedInAt).time}</Tag>
            : <Act path={`/v1/events/${id}/attendees/${a.id}/check-in`} back={back} inline><Btn kind="line">Check in</Btn></Act>}</div>))
        : <p className="muted">Nobody is registered yet.</p>}
    </div>
  );
}
// RR-165 (E-22): once the event has ended, three steps: thank the guests who came, send the two-question survey, follow up.
async function AfterEvent({ id, back }: { id: string; back: string }) {
  const r = await api<any>(`/v1/events/${id}/after`);
  if (!r.ok || !r.data.ended) return null;
  const a = r.data; const res = a.results;
  return (
    <div className="panel" id="after-event" data-testid="after-event" style={{ marginTop: 20 }}><h2>After the event</h2>
      <p className="small muted">{a.came} came. 1 Thank your guests. 2 Send the two-question survey. 3 Follow up with the guests who agreed.</p>
      <div className="row" data-testid="after-thanks"><div><b>1. Thank your guests</b><div className="small muted">An in-app note to everyone checked in at the door. It goes once.</div></div>
        {a.thanks ? <Tag gold>Sent to {a.thanks.count}</Tag> : null}</div>
      {a.thanks ? <p className="small">{a.thanks.message}</p> : a.came ? <Act path={`/v1/events/${id}/after/thank-you`} back={back} ok="thanksSent"><Field label="Your note" name="message" type="textarea" rows={3} required defaultValue="Thank you for coming. It was good to see you, and I hope you met someone worth knowing. See you at the next one." /><Btn>Send thank-you note</Btn></Act>
        : <p className="small muted">Nobody was checked in at the door, so there is no one to thank yet.</p>}
      <div className="row" data-testid="after-survey"><div><b>2. Send the survey</b><div className="small muted">How useful it was (1 to 5), whether they would come again, and an optional comment. Only you see the answers.</div></div>
        {a.survey ? <Tag gold>Sent to {a.survey.count}</Tag> : null}</div>
      {a.survey ? <p className="small" data-testid="survey-results">{res.responses} answered{res.averageRating != null ? ` · average ${res.averageRating} of 5` : ''} · {res.wouldComeAgain} would come again · {res.wouldNotComeAgain} would not</p>
        : a.came ? <Act path={`/v1/events/${id}/after/survey`} back={back} ok="surveySent"><Btn kind="line">Send survey</Btn></Act> : null}
      {a.survey && res.comments.length ? <div className="small">{res.comments.map((c: string, i: number) => <p key={i} style={{ margin: '4px 0' }}>"{c}"</p>)}</div> : null}
      <div className="row"><div><b>3. Follow up</b><div className="small muted">{a.agreedToFollowUp} of the guests who came agreed to follow-up. They are in your CRM.</div></div>
        {a.agreedToFollowUp ? <a className="btn btn-line" href="#follow-up">Open the follow-up list</a> : null}</div>
    </div>);
}

function FollowUp({ att }: { att: any[] }) {
  const came = att.filter(a => a.status === 'confirmed' && a.checkedInAt);
  const yes = came.filter(a => a.followupConsent);
  return (
    <div className="panel" id="follow-up" data-testid="follow-up"><h2>Follow up</h2>
      <p className="small muted">{came.length} came. {yes.length} agreed to follow-up; only they are in your CRM. Each record shows Registered and Attended.</p>
      {yes.map(a => <div key={a.id} className="row small" data-testid="follow-up-row"><span>{a.name ?? 'Guest'}{a.business ? `, ${a.business}` : ''}</span>
        {a.crmContactId ? <Link href={`/portal/crm?contact=${a.crmContactId}`}>Open in my CRM</Link> : <span className="muted">Not in your CRM</span>}</div>)}
    </div>
  );
}

// Sponsors named on the event; each sponsor's profile lists the events it sponsors.
async function EventSponsors({ id, e, back }: { id: string; e: any; back: string }) {
  const r = await api<{ sponsors: any[] }>('/v1/spotlight/sponsors/current', { auth: false });
  const list = r.ok ? r.data.sponsors : [];
  const chosen = new Set<string>(e.sponsorBusinessIds ?? []);
  return (
    <Act path={`/v1/events/${id}`} method="PATCH" back={back} className="panel"><h2>Event sponsors</h2>
      <input type="hidden" name="sponsorBusinessIds:j" value="[]" />
      {list.length ? <label className="fld"><span>THE NET sponsors backing this event</span><select name="sponsorBusinessIds:a" multiple size={Math.min(6, list.length)} defaultValue={[...chosen]}>
        {list.map(s => <option key={s.businessId} value={s.businessId}>{s.name}, {s.tier}</option>)}</select></label>
        : <p className="muted">THE NET has no current sponsors to name yet.</p>}
      <p className="small muted">Choose THE NET sponsors who are backing this event. Your event then appears on their sponsor page while their sponsorship is active. Your own business sponsors go in the description.</p><Btn kind="line">Save sponsors</Btn></Act>
  );
}

async function Hosting() {
  const r = await api<{ events: any[] }>('/v1/events?hosting=true&limit=60');
  if (!r.ok) return <ApiNotice error={r} />;
  return r.data.events.length ? <div className="panel">{r.data.events.map(e => (
    <div key={e.id} className="row"><div><a href={`/portal/events?id=${e.id}`}><b>{e.title}</b></a> <StatusTag kind="event" status={e.status} gold /><div className="small muted">{dateParts(e.startsAt, e.timeZone).long}{e.networkEvent ? ` · ${e.confirmed} registered` : ' · member event'}</div></div></div>))}</div>
    : <div className="panel"><p className="muted">You aren’t hosting any upcoming events.</p></div>;
}

async function Manage({ id, sp, bizId }: { id: string; sp: { err?: string; ok?: string; pq?: string }; bizId: string | null }) {
  const r = await api<any>(`/v1/events/${id}`);
  if (!r.ok) return (<><Title>Event</Title><ApiNotice error={r} /></>);
  const e = r.data.event;
  const back = `/portal/events?id=${id}`;
  const [sum, att, ppl, ind, prt] = await Promise.all([api<any>(`/v1/events/${id}/invites/summary`), api<any>(`/v1/events/${id}/attendees`), people(), api<{ industries: any[] }>('/v1/industries', { auth: false }), api<{ partners: any[] }>(`/v1/event-partners/events/${id}`)]);
  const pl = prt.ok ? prt.data.partners : [];
  const partnerSum = { approved: pl.filter(p => p.status === 'approved').length, invited: pl.filter(p => p.status === 'invited').length, regs: pl.reduce((n, p) => n + p.links.reduce((m: number, l: any) => m + l.registrations, 0), 0) };
  const owner = sum.ok;
  const d = dateParts(e.startsAt, e.timeZone);
  const member = e.networkEvent === false;
  return (
    <>
      <Title sub={dots(`${d.long} ${d.time}`, eventPlace(e), human(e.status))}>{e.title}</Title>
      <Flash sp={sp} />
      {e.description ? <p>{e.description}</p> : null}
      {!owner && member ? <p className="small" data-testid="invite-contact-host">To attend, contact the host. <Link href={`/events/${id}`}>See how to reach {e.organizerName}</Link>.</p> : null}
      {!owner ? (r.data.myInvite && !r.data.myInvite.response ? <div className="btns"><Act path={`/v1/events/invites/${r.data.myInvite.id}/respond`} back={back}><input type="hidden" name="response" value="going" />{member ? null : <Check label="The host may follow up with me after the event (shares my name and email with the host)." name="followupConsent:b" />}<Btn>I’m in</Btn></Act><Act path={`/v1/events/invites/${r.data.myInvite.id}/respond`} back={back}><input type="hidden" name="response" value="declined" /><Btn kind="quiet">Can’t make it</Btn></Act></div> : null)
        : null}
      {!owner ? <MeetingContribute id={id} back={back} /> : null}
      {!owner && Date.parse(e.endsAt) <= Date.now() && ['published', 'completed'].includes(e.status) ? <EventRecap id={id} back={back} authenticated editor offset={Math.max(0, Math.min(10000, Math.floor(Number((sp as { recapOffset?: string }).recapOffset) || 0)))} /> : null}
      {!owner ? null : (<>
          <StatusBox e={e} />
          {member ? <MemberSteps e={e} sum={sum.data} partners={partnerSum} /> : <HostSteps e={e} sum={sum.data} att={att.ok ? att.data.attendees : []} partners={partnerSum} />}
          <div className="grid g4" style={{ marginBottom: 20 }}><Stat n={sum.data.invited} label="Invited" /><Stat n={sum.data.going} label={member ? 'Said I’m in' : 'Going'} gold /><Stat n={sum.data.declined} label="Can’t make it" /><Stat n={sum.data.noResponse} label="No answer yet" /></div>
          <div className="btns">{e.status === 'draft' ? <Act path={`/v1/events/${id}/publish`} back={back} ok={member ? 'publishMember' : 'publish'}><Btn>Publish</Btn></Act> : null}
            {!member && att.ok && att.data.attendees.length ? <a className="btn btn-line" href={`/api/events/${id}/attendees`}>Download RSVP list, CSV</a> : null}
            {e.status === 'published' && Date.parse(e.endsAt ?? e.startsAt) > Date.now() && sum.data.noResponse > 0 ? <Act path={`/v1/ecosystem/events/${id}/remind`} back={back}><Btn kind="line">Remind the {sum.data.noResponse} who have not answered</Btn></Act> : null}</div>
          {e.status === 'published' && Date.parse(e.endsAt ?? e.startsAt) > Date.now() && sum.data.noResponse > 0 ? <p className="small muted">Reminders go to members' notifications. One a day, three per event at most.</p> : null}
          <div className="grid g2">
            {e.status !== 'published' || Date.parse(e.endsAt ?? e.startsAt) <= Date.now() ? <div className="panel" id="invite" data-testid="invite-closed" style={{ opacity: 0.6 }}><h2>Send instant invites</h2><p className="muted">{e.status === 'published' ? 'This event has ended, so invites are closed.' : 'Invites open once the event is published.'}</p></div> :
            <Act path={`/v1/events/${id}/invites`} back={back} className="panel" id="invite" ok="invites"><h2>Send instant invites</h2><InviteAudience audiences={AUD} industries={ind.ok ? ind.data.industries.filter((x: any) => !x.parentId).map((x: any) => [String(x.id), x.name] as [string, string]) : []} people={ppl} />
              <Field label="Note, 280 characters at most" name="note" /><p className="small muted">Invites arrive in Notifications, Home, the feed and the calendar. Members who opted out of invites are skipped.</p><Btn>Send invites</Btn></Act>}
            {member ? <WebsitePartners id={id} e={e} back={back} bizId={bizId} pq={typeof sp.pq === 'string' ? sp.pq.slice(0, 120) : ''} /> : <div className="panel"><h2>RSVP list</h2>{!att.ok ? <ApiNotice error={att} /> : att.data.attendees.length ? att.data.attendees.map((a: any) => <div key={a.id} className="row small"><span>{a.name}{a.business ? `, ${a.business}` : ''}</span><Tag gold={a.status === 'confirmed'}>{human(a.status)}{a.waitlistPosition ? ` ${a.waitlistPosition}` : ''}</Tag></div>) : <p className="muted">No registrations yet.</p>}</div>}
          </div>
          {!member && att.ok ? <div className="grid g2"><DoorList id={id} att={att.data.attendees} back={back} /><FollowUp att={att.data.attendees} /></div> : null}
          {member ? null : <AfterEvent id={id} back={back} />}
          <MeetingBoard id={id} e={e} back={back} />
          {Date.parse(e.endsAt) <= Date.now() && ['published', 'completed'].includes(e.status) ? <EventRecap id={id} back={back} authenticated editor offset={Math.max(0, Math.min(10000, Math.floor(Number((sp as { recapOffset?: string }).recapOffset) || 0)))} /> : null}
          {['canceled', 'completed'].includes(e.status) || Date.parse(e.endsAt ?? e.startsAt) <= Date.now() ? null : <EditDetails e={e} back={back} />}
          {member ? null : <EventResults id={id} />}
          <EventSponsors id={id} e={e} back={back} />
          {member ? null : <WebsitePartners id={id} e={e} back={back} bizId={bizId} pq={typeof sp.pq === 'string' ? sp.pq.slice(0, 120) : ''} />}
          {e.status !== 'canceled' ? <Act path={`/v1/events/${id}/cancel`} back={back} className="panel"><h2>Cancel this event</h2><Field label={member ? 'Reason, shown on the event page' : 'Reason, sent to everyone registered'} name="reason" required /><Check label="Cancel the whole series" name="wholeSeries:b" /><Btn kind="quiet">Cancel event</Btn></Act> : null}
        </>)}
      <p className="small"><a href="/portal/events">All events</a></p>
    </>
  );
}

// E-09 Add to My Site, host side: invite member businesses to place this public event on their websites and see what each link brought in.
async function WebsitePartners({ id, e, back, bizId, pq }: { id: string; e: any; back: string; bizId: string | null; pq: string }) {
  const [r, dir] = await Promise.all([api<{ partners: any[]; directRegistrations: number }>(`/v1/event-partners/events/${id}`), pq ? api<{ businesses: { id: string; name: string }[] }>(`/v1/businesses?limit=50&q=${encodeURIComponent(pq)}`).then(x => (x.ok ? x.data.businesses.filter(b => b.id !== bizId).map(b => [b.id, b.name] as [string, string]) : [])) : directory(bizId)]);
  if (!r.ok) return <ApiNotice error={r} />;
  const taken = new Set(r.data.partners.filter(p => ['invited', 'approved'].includes(p.status)).map(p => p.business.id));
  const member = e.networkEvent === false;
  return (
    <div className="panel" id="partners" data-testid="website-partners"><h2>{member ? 'Co-hosts' : 'Partner businesses'}</h2>
      {member ? <p className="small muted" data-testid="cohost-explain">Put this event on with other members. Invite a member business below. It accepts on its own Events screen under Co-hosting, is named as a co-host on the event page, and shares the event with its own customers and followers. People who want to come contact you.</p> : <p className="small muted">Ask other member businesses to promote your event to their own customers and followers. Every sign-up they bring lands on your one list, and you see how many each partner brought in. Invite one below. It accepts on its own Events screen, then shares its own links {e.visibility === 'public' ? 'by email, social posts, print and an embed or link card on its website' : 'by email and social posts (this event is for members, so it is not placed on public websites)'}. Everyone who signs up through a partner link lands on this one list, so capacity, the waitlist and duplicate checks apply once. You see how many each partner brought. A member who signs up through a partner link can agree to let that partner follow up too, and then also lands in the partner's CRM. {r.data.directRegistrations} registered directly on THE NET.</p>}
      {r.data.partners.length ? r.data.partners.map(p => (
        <div key={p.id} className="row"><div><b>{p.business.name}</b> <Tag gold={p.status === 'approved'}>{human(p.status)}</Tag>
          <div className="small muted">{p.links.length ? p.links.map((l: any) => member ? `${human(l.channel)}: ${l.clicks} clicks` : `${human(l.channel)}: ${l.clicks} clicks, ${l.registrations} registered`).join(' · ') : 'No links yet'}</div></div>
          {['invited', 'approved'].includes(p.status) ? <Act path={`/v1/event-partners/${p.id}`} back={back}><input type="hidden" name="action" value="remove" /><Btn kind="quiet">Remove</Btn></Act> : null}</div>)) : <p className="muted">{member ? 'No co-hosts yet.' : 'No partners yet.'}</p>}
      {['canceled', 'completed'].includes(e.status) || Date.parse(e.endsAt ?? e.startsAt) <= Date.now() ? null : <Act path={`/v1/event-partners/events/${id}`} back={back}>
        <Pick label={pq ? `Invite a member business matching ${pq}` : 'Invite a member business'} name="businessId" options={dir.filter(([v]) => !taken.has(v))} required /><Btn kind="line">{member ? 'Invite co-host' : 'Invite partner'}</Btn></Act>}
      {['canceled', 'completed'].includes(e.status) || Date.parse(e.endsAt ?? e.startsAt) <= Date.now() ? null : <form method="get" action="/portal/events#partners" className="row" data-testid="partner-search"><input type="hidden" name="id" value={id} /><label className="fld" style={{ flex: 1 }}><span>Find a business by name</span><input name="pq" defaultValue={pq} maxLength={120} key={pq} /></label><Btn kind="quiet">Find</Btn></form>}
    </div>
  );
}

// E-09 Add to My Site, partner side: answer invitations, list the websites allowed to show the embed, and copy the embed, link card and referral links.
async function OnMySite({ bizId, back }: { bizId: string; back: string }) {
  const r = await api<{ partners: any[] }>(`/v1/event-partners/mine?businessId=${bizId}`);
  if (!r.ok) return <ApiNotice error={r} />;
  if (!r.data.partners.length) return <Empty title="No partner events yet">When a host invites your business to partner on an event, it appears here with your own links to share.</Empty>;
  const site = process.env.SITE_URL ?? '';
  return (<>{r.data.partners.map(p => {
    const embed = p.links.find((l: any) => l.channel === 'embed');
    const card = p.links.find((l: any) => l.channel === 'link_card');
    const d = dateParts(p.eventStartsAt, 'America/Chicago');
    return (
      <div key={p.id} className="panel" data-testid={`partner-${p.id}`}><h2>{p.eventTitle}</h2>
        <p className="small muted">{d.long} · hosted by {p.hostName} · <Tag gold={p.status === 'approved'}>{human(p.status)}</Tag> {p.eventStatus === 'canceled' ? <Tag>Canceled</Tag> : p.embedReady ? null : <Tag>Waiting for THE NET to approve the event</Tag>}</p>
        {p.status === 'invited' && p.networkEvent === false ? <p className="small" data-testid="partner-explain">{p.hostName} invited your business to co-host this member event. Accepting names your business as a co-host on the event page and gives you your own links to share with your customers and followers. People who want to come contact the host. Nothing is posted for you.</p> : null}
        {p.status === 'invited' && p.networkEvent !== false ? <p className="small" data-testid="partner-explain">Accepting makes your business a partner on this event. You get your own links to share with your customers and followers{p.eventVisibility === 'public' ? ' and an embed for your website' : ''}. People who sign up through your links join the host's one list, you both see how many you brought, and members who agree to it are added to your CRM as leads. Nothing is posted for you.</p> : null}
        {p.status === 'invited' ? <div className="btns">
          <Act path={`/v1/event-partners/${p.id}`} back={back}><input type="hidden" name="action" value="approve" /><Btn>{p.networkEvent === false ? 'Accept and co-host' : 'Accept and partner'}</Btn></Act>
          <Act path={`/v1/event-partners/${p.id}`} back={back}><input type="hidden" name="action" value="decline" /><Btn kind="quiet">Decline</Btn></Act></div> : null}
        {p.status === 'approved' ? (<>
          {p.eventVisibility === 'public' ? <p className="small muted" data-testid="embed-explain">Embed code is a box you paste into your website so the event shows there with a Register button. Link card is a ready-made button-style link. Type your website address below so the box is allowed to show on it.</p> : null}
          {p.eventVisibility === 'public' ? <Act path={`/v1/event-partners/${p.id}/origins`} method="PUT" back={back}>
            <Field label="Your website address, like https://www.example.com (separate several with commas)" name="origins:a" type="textarea" rows={2} defaultValue={p.allowedOrigins.join(', ')} /><Btn kind="line">Save websites</Btn></Act> : null}
          <div className="btns">{(p.eventVisibility === 'public' ? ['embed', 'link_card', 'website', 'email', 'social', 'print'] : ['email', 'social', 'other']).filter(c => !p.links.some((l: any) => l.channel === c)).map(c => (
            <Act key={c} path={`/v1/event-partners/${p.id}/links`} back={back}><input type="hidden" name="channel" value={c} /><Btn kind="line">{`Get ${human(c)} link`}</Btn></Act>))}</div>
          {p.links.map((l: any) => <div key={l.id} className="row small"><span>{human(l.channel)}: <code>{l.url}</code></span><span>{l.clicks} clicks{p.networkEvent === false ? "" : ` · ${l.registrations} registered`}</span></div>)}
          {embed ? <Field label="Embed code for your website" name="embedcode" type="textarea" rows={3} defaultValue={`<iframe src="${site}/embed/${embed.token}" title="${p.eventTitle.replace(/"/g, '')}" style="width:100%;min-height:360px;border:0" loading="lazy"></iframe>`} /> : null}
          {card ? <Field label="Link card for your website" name="cardcode" type="textarea" rows={3} defaultValue={`<a href="${card.url}" style="display:block;padding:16px;border:1px solid #c9a96e;border-radius:8px;text-decoration:none;color:#04140f"><b>${p.eventTitle.replace(/[<>"]/g, '')}</b><br>${d.long}<br>Register on THE NET</a>`} /> : null}
          {embed ? <p className="small"><a href={`/embed/${embed.token}`} target="_blank" rel="noopener">Preview the embed</a> · <a href={`/api/events/${p.eventId}/ics`}>Add-to-calendar file</a></p> : null}
        </>) : null}
      </div>);
  })}</>);
}

// RR-156 (S25-0305): event results for the host.
// RR-206 (V30 0061): one private meeting board per event for the organizer's team, and a way for registered attendees to share an
// offer, need or idea with the organizer. Attendees never see the board itself.
async function MeetingBoard({ id, e, back }: { id: string; e: any; back: string }) {
  const r = await api<{ host: boolean; boardId: string | null; archived: boolean }>(`/v1/ecosystem/whiteboards/event/${id}`);
  if (!r.ok || !r.data.host) return null;
  return <div className="panel" data-testid="meeting-board"><h2>Meeting board</h2>
    <p className="small muted">A private board for your team to plan this event and capture what came out of it. Registered guests can send you an offer, a need or an idea, and it lands here. Turn any note into a follow-up task in your CRM.</p>
    {r.data.boardId ? <a className="btn btn-line" href={`/portal/whiteboard?id=${r.data.boardId}`} data-testid="meeting-board-open">Open the meeting board</a>
      : ['canceled', 'suspended'].includes(e.status) ? <p className="small muted">This event is closed.</p>
      : <Act path={`/v1/ecosystem/whiteboards/event/${id}`} back={back} next="/portal/whiteboard?id={id}"><Btn kind="line">Start the meeting board</Btn></Act>}
  </div>;
}

async function MeetingContribute({ id, back }: { id: string; back: string }) {
  const r = await api<{ canContribute: boolean }>(`/v1/ecosystem/whiteboards/event/${id}`);
  if (!r.ok || !r.data.canContribute) return null;
  return <Act path={`/v1/ecosystem/whiteboards/event/${id}/contribute`} back={back} className="panel" ok="meetingShared">
    <div data-testid="meeting-contribute"><h2>Send the host an offer, a need or an idea</h2>
    <p className="small muted">The host sees your note and your name on their private meeting board. You won't see the board or anyone else's notes.</p>
    <input type="hidden" name="clientKey" value={randomUUID()} />
    <div className="grid g2"><Pick label="Kind of note" name="lane" required options={[['offers', 'Something I can offer'], ['needs', 'Something I need'], ['ideas', 'An idea']]} /><Field label="Your note, 1,000 characters at most" name="body" required /></div>
    <label className="small chk"><input type="checkbox" name="shareWithOrganizer:b" required /> Share this note and my name with the host</label>
    <Btn>Send to the host</Btn></div></Act>;
}

async function EventResults({ id }: { id: string }) {
  const r = await api<any>(`/v1/events/${id}/analytics`);
  if (!r.ok) return <ApiNotice error={r} />;
  const a = r.data; const pc = (v: number | null) => (v == null ? 'Not yet' : `${v}%`);
  return (
    <div className="panel" data-testid="event-results" style={{ marginTop: 20 }}>
      <h2>Event results</h2>
      <div className="grid g4">
        <div data-fig="visits"><Stat n={a.visits} label="Page visits" /></div>
        <div data-fig="registered"><Stat n={a.registered} label="Seats registered" gold /></div>
        <div data-fig="checkedIn"><Stat n={a.checkedIn} label="Checked in" /></div>
        <div data-fig="attendancePct"><Stat n={pc(a.attendancePct)} label="Attendance" /></div>
      </div>
      <details><summary className="small">More detail</summary>
      <p className="small" data-testid="event-results-detail">{a.visitsLast7Days} visits in the last 7 days · {pc(a.registeredFromVisitsPct)} of visits registered · {a.waitlisted} on the waitlist{a.pendingPayment ? ` · ${a.pendingPayment} waiting for payment` : ''} · {a.canceled} canceled · {a.followUpConsent} agreed to follow-up · {a.fromPartners} through partner websites · {a.guests} guests</p>
      <p className="small muted">{a.definitions.visits} {a.definitions.attendancePct}</p></details>
    </div>
  );
}

// RR-164 (E-03): what the two audience choices mean together.
function WhoHelp({ member }: { member?: boolean }) {
  if (member) return <p className="small muted" data-testid="who-help">Who can see it: Members shows the event inside THE NET only and it goes live when you publish. The public site also lists it on thenetdfw.com for anyone, after THE NET approves it. Either way, people who want to come contact you.</p>;
  return <p className="small muted" data-testid="who-help">Who can come: who may register. Guests are people who are not members. Who can see it: Members shows the event inside THE NET only and it goes live when you publish. The public site also lists it on thenetdfw.com for anyone, after THE NET approves it. To let anyone come, choose The public site.</p>;
}

// RR-164 (E-06, E-07): where the event stands and what the host can do next.
function StatusBox({ e }: { e: any }) {
  const t: Record<string, string> = e.networkEvent === false ? {
    draft: 'Draft. Only you can see this event. Press Publish when the details are right.',
    pending_approval: 'Waiting for approval. THE NET reviews public events before they go live. You will get a notification when it is approved. Meanwhile you can line up co-hosts.',
    published: 'Live. Members can see it. Next, bring in co-hosts and invite members. People who want to come contact you.',
    canceled: 'Canceled. The event page says so.',
    completed: 'Finished.',
  } : {
    draft: 'Draft. Only you can see this event. Press Publish when the details are right.',
    pending_approval: 'Waiting for approval. THE NET reviews public events before they go live. You will get a notification when it is approved. Meanwhile you can line up partner businesses and sponsors.',
    published: 'Live. Members can see it and register. Next, send invites.',
    canceled: 'Canceled. Everyone registered was told.',
    completed: 'Finished. See your results and follow up below.',
  };
  // Click test P2-W02: a published event whose end time has passed is over, not open for sign-up.
  if (e.status === 'published' && Date.parse(e.endsAt ?? e.startsAt) <= Date.now()) return <div className="notice" data-testid="event-status" style={{ marginBottom: 16 }}>{e.networkEvent === false ? 'Ended. This event is over. You can add photos and videos from it below.' : 'Ended. Sign-up and invites are closed. Add photos and videos and follow up below.'}</div>;
  return t[e.status] ? <div className="notice" data-testid="event-status" style={{ marginBottom: 16 }}>{t[e.status]}</div> : null;
}

// RR-164 (E-04, E-14): the host changes the details after saving. Date or place changes are sent to everyone registered.
function centralLocal(iso: string | null) {
  if (!iso) return '';
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(iso));
  const g = (k: string) => p.find(x => x.type === k)?.value ?? '';
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}`;
}
function EditDetails({ e, back }: { e: any; back: string }) {
  return (
    <details className="panel" data-testid="edit-details"><summary><b>Edit details</b></summary>
      <Act path={`/v1/events/${e.id}`} method="PATCH" back={back} ok={e.networkEvent === false ? 'eventSavedMember' : 'eventSaved'}>
        <p className="small muted">{e.networkEvent === false ? 'Changes show on the event page right away.' : 'Changes to the date, time or place are sent to everyone registered.'}{e.visibility === 'members' && e.status === 'published' ? ' Changing Who can see it to The public site sends the event to THE NET for approval; it stays off the public site until approved.' : ''}</p>
        <Field label="Title" name="title" required defaultValue={e.title} />
        <Field label="Description" name="description" type="textarea" rows={4} defaultValue={e.description ?? ''} />
        <div className="grid g3"><Field label="Starts, Central" name="startsAt:dt" type="datetime-local" required defaultValue={centralLocal(e.startsAt)} /><Field label="Ends, Central" name="endsAt:dt" type="datetime-local" required defaultValue={centralLocal(e.endsAt)} />{e.networkEvent === false ? null : <Field label="Capacity" name="capacity:n" type="number" min={1} defaultValue={e.capacity ?? ''} />}</div>
        <div className="grid g3"><Field label="Venue" name="venueName" defaultValue={e.venueName ?? ''} /><Field label="Address" name="address" defaultValue={e.address ?? ''} /><Field label="Online link" name="virtualUrl" type="url" placeholder="https://" defaultValue={e.virtualUrl ?? ''} /></div>
        <div className="grid g2">{e.networkEvent === false ? null : <Pick label="Who can come" name="guestEligibility" options={[['members_only', 'Members only'], ['members_and_guests', 'Members and guests'], ['public', 'Anyone']]} required defaultValue={e.guestEligibility} />}
          <Pick label="Who can see it" name="visibility" options={[['members', 'Members'], ['public', 'The public site']]} required defaultValue={e.visibility} /></div>
        <WhoHelp member={e.networkEvent === false} />
        {e.networkEvent === false ? null : <Field label="Cancellation policy" name="cancellationPolicy" type="textarea" rows={2} defaultValue={e.cancellationPolicy ?? ''} />}<Field label="Accessibility details" name="accessibility" defaultValue={e.accessibility ?? ''} />
        <Btn kind="line">Save changes</Btn></Act>
    </details>
  );
}
