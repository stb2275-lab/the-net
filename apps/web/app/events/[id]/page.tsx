import Link from 'next/link';
import { EventRecap } from '@/components/portal/EventRecap';
import { api, currentUser } from '@/lib/api';
import { dateParts, dots, eventPlace } from '@/lib/format';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Flash, Check, Pick } from '@/components/portal/Kit';
import { pageMeta } from '@/lib/seo';
import { ViewBeacon } from '@/components/ViewBeacon';
import { HANDLE_PLATFORMS, handleUrl } from '@/lib/handles';

export const dynamic = 'force-dynamic';
type P = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> };
const okRef = (r?: string) => (r && /^[A-Za-z0-9_-]{16}$/.test(r) ? r : undefined);

// The link card: sharing an event link shows its title, date and place.
export async function generateMetadata({ params }: P) {
  const { id } = await params;
  const r = await api<{ event: any }>(`/v1/events/${id}`, { auth: false });
  if (!r.ok) return { title: 'Event' };
  const e = r.data.event; const d = dateParts(e.startsAt, e.timeZone);
  const desc = dots(`${d.long} ${d.time}`, eventPlace(e), `Hosted by ${e.organizerName}`);
  return pageMeta(e.title, desc, `/events/${id}`);
}

export default async function EventPage({ params, searchParams }: P) {
  const { id } = await params; const sp = await searchParams;
  const ref = okRef(sp.ref);
  const me = await currentUser();
  const r = await api<{ event: any; myRegistration?: any; myInvite?: any; host?: any; cohosts?: any[] }>(`/v1/events/${id}`, { auth: !!me });
  if (!r.ok) return <section className="section"><div className="wrap"><ApiNotice error={r} /><p><Link href="/events">All events</Link></p></div></section>;
  const e = r.data.event; const d = dateParts(e.startsAt, e.timeZone);
  // RR-184: a member's event is an announcement. People attend by contacting the host; THE NET registers nobody for it.
  const memberEvent = e.networkEvent === false;
  // Full audit A-W02: once an event has ended, sign-up, the follow-up box and the host contact panel are closed; the page says so and keeps the recap.
  const ended = ['published', 'completed'].includes(e.status) && Date.parse(e.endsAt) <= Date.now();
  const host = r.data.host; const cohosts = r.data.cohosts ?? [];
  const back = `/events/${id}${ref ? `?ref=${ref}` : ''}`;
  const mine = r.data.myRegistration;
  // RR-162: when the visitor came through a partner business's link, name that business and offer its own follow-up box.
  const via = ref ? await api<{ partner: { name: string; slug: string }; consentText: string }>(`/v1/event-partners/link/${ref}/partner?eventId=${id}`, { auth: false }) : null;
  const partner = via && via.ok ? via.data : null;
  // RR-165 (E-19, E-22): the member's ticket to show at the door, and the host's survey once it is sent.
  const ticket = me && mine?.status === 'confirmed' ? await api<{ ticket: any }>(`/v1/events/${id}/my-ticket`) : null;
  const tk = ticket && ticket.ok ? ticket.data.ticket : null;
  const sv = me && mine?.checked_in_at ? await api<{ survey: { questions: any[]; answered: boolean } | null }>(`/v1/events/${id}/survey`) : null;
  const survey = sv && sv.ok ? sv.data.survey : null;
  return (
    <section className="section">
      <div className="wrap" style={{ maxWidth: 820 }}>
        {partner ? <p className="small" data-testid="shared-by">Shared with you by <Link href={`/m/${partner.partner.slug}`}>{partner.partner.name}</Link>, a partner business on this event.</p> : null}
        {e.status === 'published' || e.status === 'completed' ? <ViewBeacon kind="event" eventId={id} /> : null}
        <p className="eyebrow">{memberEvent ? 'Member event' : "THE NET event"} · Hosted by {e.organizerSlug ? <Link href={`/m/${e.organizerSlug}`}>{e.organizerName}</Link> : e.organizerName}
          {cohosts.length ? <span data-testid="cohosts"> with {cohosts.map((c: any, i: number) => <span key={c.businessId}>{i ? (i === cohosts.length - 1 ? ' and ' : ', ') : ''}<Link href={`/m/${c.slug}`} data-testid="cohost">{c.name}</Link></span>)}</span> : null}</p>
        <h1>{e.title}</h1>
        {e.status === 'canceled' ? <div className="notice" role="alert" data-testid="canceled-notice"><b>This event was canceled.</b>{e.canceledReason ? ` ${e.canceledReason}` : ''}</div> : null}
        <p className="lede">{dots(d.long, d.time, e.venueName || (!e.address && e.hasVirtualLink ? 'Online' : ''), e.address)}</p>
        {e.description ? <p style={{ whiteSpace: 'pre-wrap' }}>{e.description}</p> : null}
        {ended ? <div className="notice" data-testid="event-ended"><b>The event has ended.</b> {mine && ['confirmed', 'waitlisted'].includes(mine.status) ? (mine.checked_in_at ? 'You were checked in. ' : mine.status === 'confirmed' ? 'You were registered. ' : '') : ''}<Link href="/events">See what's coming up on the events calendar</Link>.</div> : null}
        {memberEvent || ended ? null : <p className="small muted">{e.spotsLeft != null ? (e.spotsLeft > 0 ? `${e.spotsLeft} spots left` : 'Full. New registrations join the waitlist.') : 'Open registration'}</p>}
        {ended ? null : <p><a className="btn btn-line" href={`/api/events/${id}/ics`}>Add to my calendar</a></p>}
        <Flash sp={sp as any} />
        {ended ? null : memberEvent ? (e.status === 'published' ? <div className="panel" id="host" data-testid="contact-host"><h2>{host?.attendLine ?? 'To attend, contact the host.'}</h2>
            <p className="small muted">This is a member's event. Members put on events together and invite each other, and THE NET helps people find them. THE NET does not sign anyone up, so reach out to {e.organizerName} directly.</p>
            {host?.contact && Object.keys(host.contact).length ? <dl className="bcard-fields" data-testid="host-contact">
              {host.contact.personName ? <div><dt>Contact</dt><dd>{host.contact.personName}{host.contact.personTitle ? `, ${host.contact.personTitle}` : ''}</dd></div> : null}
              {host.contact.phone ? <div><dt>Phone</dt><dd><a href={`tel:${host.contact.phone.replace(/[^0-9+]/g, '')}`}>{host.contact.phone}</a></dd></div> : null}
              {host.contact.email ? <div><dt>Email</dt><dd><a href={`mailto:${host.contact.email}?subject=${encodeURIComponent(e.title)}`}>{host.contact.email}</a></dd></div> : null}
              {host.contact.address ? <div><dt>Address</dt><dd>{host.contact.address}</dd></div> : null}
              {host.contact.hours ? <div><dt>Hours</dt><dd>{host.contact.hours}</dd></div> : null}
            </dl> : <p className="small" data-testid="host-contact-none">{me ? 'The host has not shared contact details on THE NET yet. Visit their page to send a message.' : 'Sign in to see more of the host\'s contact details.'}</p>}
            {HANDLE_PLATFORMS.some(([k]) => host?.socialHandles?.[k]) ? <p className="small" data-testid="host-socials">{HANDLE_PLATFORMS.filter(([k]) => host.socialHandles[k]).map(([k, label], i) => <span key={k}>{i ? ' · ' : ''}<a href={handleUrl(k, host.socialHandles[k])} rel="noopener noreferrer nofollow" target="_blank">{label}</a></span>)}</p> : null}
            {e.organizerSlug ? <p><Link className="btn btn-gold" href={`/m/${e.organizerSlug}#ask`} data-testid="message-host">Message {e.organizerName}</Link></p> : null}
            {r.data.myInvite ? <p className="small muted" data-testid="my-answer">{r.data.myInvite.response ? `You told the host: ${({ going: "I'm in", maybe: 'Maybe', declined: "Can't make it" } as Record<string, string>)[r.data.myInvite.response] ?? r.data.myInvite.response}.` : 'You were invited.'}</p> : null}
          </div> : null)
          : e.status !== 'published' ? null : mine ? <div className="notice" data-testid="my-registration">You are registered{mine.status === 'confirmed' ? '. On the day, give your name at the door and the host checks you in' : ''}{mine.status === 'waitlisted' ? ` on the waitlist, position ${mine.waitlist_position ?? ''}` : mine.status === 'pending_payment' ? ', waiting for payment' : ''}.
            {['confirmed', 'waitlisted', 'pending_payment'].includes(mine.status) && !mine.checked_in_at ? <Act path={`/v1/events/registrations/${mine.id}/cancel`} back={back} inline><Btn kind="line">Cancel my registration</Btn></Act> : null}
            {e.cancellationPolicy ? <div className="small muted">Cancellation policy: {e.cancellationPolicy}</div> : null}</div>
          : me ? (
            <Act path={`/v1/events/${id}/register`} back={back} className="panel" ok="registered">{e.cancellationPolicy ? <><p className="small" data-testid="cancel-policy">Cancellation policy: {e.cancellationPolicy}</p><label className="small" style={{ display: 'block', marginBottom: 8 }}><input type="checkbox" name="policyAccepted:b" required /> I have read the cancellation policy</label></> : <input type="hidden" name="policyAccepted:b" value="true" />}<Check label="The host may follow up with me after the event (shares my name and email with the host)." name="followupConsent:b" />{partner ? <Check label={`${partner.partner.name} may also follow up with me. ${partner.consentText}`} name="partnerFollowupConsent:b" /> : null}{ref ? <input type="hidden" name="ref" value={ref} /> : null}<Btn>Register</Btn></Act>
          ) : e.guestEligibility === 'public' ? (
            <Act path={`/v1/events/${id}/register-guest`} back={back} className="panel"><h2>Register</h2>
              <div className="grid g2"><Field label="Name" name="name" required /><Field label="Email" name="email" type="email" required /></div>
              {e.cancellationPolicy ? <><p className="small" data-testid="guest-cancel-policy">Cancellation policy: {e.cancellationPolicy}</p><label className="small" style={{ display: 'block', marginBottom: 8 }}><input type="checkbox" name="policyAccepted:b" required /> I have read the cancellation policy</label></> : <input type="hidden" name="policyAccepted:b" value="true" />}{ref ? <input type="hidden" name="ref" value={ref} /> : null}
              <Btn>Register</Btn></Act>
          ) : <p><Link className="btn btn-gold" href={`/login?next=${encodeURIComponent(back)}`}>Sign in to register</Link></p>}
        {tk ? <div className="panel" id="ticket" data-testid="my-ticket" style={{ textAlign: 'center' }}><h2>My ticket</h2>
          {tk.checkedInAt ? <p data-testid="ticket-checked-in"><b>Checked in.</b> Enjoy the event.</p> : <p>Show this at the door. The host scans it to check you in.</p>}
          <div style={{ display: 'inline-block', width: 240, maxWidth: '100%' }} dangerouslySetInnerHTML={{ __html: tk.qrSvg }} />
          <p style={{ fontSize: 28, letterSpacing: 2, margin: '8px 0' }} data-testid="ticket-number">{tk.number}</p>
          <p className="small muted">Ticket number{tk.quantity > 1 ? ` · admits ${tk.quantity}` : ''}. If the scan does not work, give your name at the door.</p></div> : null}
        {survey && !survey.answered ? <Act path={`/v1/events/${id}/survey/responses`} back={back} className="panel" ok="surveyAnswered"><span id="survey" /><h2>Two quick questions</h2><p className="small muted">Your answers go to the host and help make the next event better.</p>
          <div data-testid="event-survey">{survey.questions.map((q: any) => q.type === 'rating'
            ? <Pick key={q.id} label={q.text} name={`answers.${q.id}:n`} required options={[['', 'Choose'], ['5', '5, very useful'], ['4', '4'], ['3', '3'], ['2', '2'], ['1', '1, not useful']]} />
            : q.type === 'choice' ? <Pick key={q.id} label={q.text} name={`answers.${q.id}`} required options={[['', 'Choose'], ...(q.options ?? []).map((o: string) => [o, o])]} />
            : <Field key={q.id} label={`${q.text} (optional)`} name={`answers.${q.id}`} type="textarea" rows={3} />)}</div>
          <Btn>Send answers</Btn></Act> : survey?.answered ? <p className="small muted" data-testid="survey-answered">You answered the host's survey. Thank you.</p> : null}
        {Date.parse(e.endsAt) <= Date.now() && ['published', 'completed'].includes(e.status) ? <EventRecap id={id} back={back} authenticated={!!me} offset={Math.max(0, Math.min(10000, Math.floor(Number(sp.recapOffset) || 0)))} /> : null}
        <p className="small"><Link href="/events">All events</Link></p>
      </div>
    </section>
  );
}
