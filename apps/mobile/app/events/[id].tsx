import React, { useEffect, useState } from 'react';
import { Linking, Switch, Text, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Screen, H1, H2, P, Eyebrow, Card, Button, LoadState, Notice } from '../../src/components/ui';
import { tagList, handleUrl } from '../../src/lib/handles';
import { api, url } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { MyTicket, EventSurvey } from '../../src/components/eventafter';
import { MeetingContribute } from '../../src/components/meetingboard';
import { EventRecapPanel, recapOpen } from '../../src/components/eventrecap';
import { SaveButton } from '../../src/components/save';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { dateTime, money } from '../../src/lib/format';
import { WEB_URL } from '../../src/lib/config';
import type { EventRow } from '../../src/lib/types';
import { kindLabel } from '../../src/lib/events';
import { color } from '../../src/theme';

type HostInfo = { name: string; slug: string | null; contact: { personName?: string; personTitle?: string; phone?: string; email?: string; address?: string; hours?: string } | null;
  socialHandles: Record<string, string> | null; attendLine: string };
type Detail = { host?: HostInfo | null; cohosts?: { businessId: string; name: string; slug: string | null }[]; event: EventRow; myRegistration: { id: string; status: string; checked_in_at?: string | null } | null; myInvite: { id: string; response: string | null } | null; tickets: { id: string; name: string; priceCents: number; membersOnly: boolean; remaining: number | null }[]; policies: { cancellation: string | null; refund: string | null } };

export default function EventScreen() {
  const { id, ref } = useLocalSearchParams<{ id: string; ref?: string }>();
  // A partner website's referral link attaches to this registration, so the partner's link counts it (website E-09).
  const partnerRef = typeof ref === 'string' && /^[A-Za-z0-9_-]{16}$/.test(ref) ? ref : undefined;
  const { t, locale } = useI18n();
  const { me } = useSession();
  const [accept, setAccept] = useState(false);
  // Website RR-162: the member chooses whether the host (and, through a partner link, that partner) may follow up.
  const [followup, setFollowup] = useState(false);
  const [partnerFollowup, setPartnerFollowup] = useState(false);
  const via = useLoad(() => partnerRef ? api<{ partner: { name: string; slug: string }; consentText: string }>(`/v1/event-partners/link/${partnerRef}/partner?eventId=${id}`, { auth: false }).catch(() => null) : Promise.resolve(null), [partnerRef, id]);
  const partner = via.data ?? null;
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const { data, error, loading, offline, reload } = useLoad(() => api<Detail>(`/v1/events/${id}`), [id, me?.user.id], 'event-' + id);
  const e = data?.event;
  // Website RR-184 (Steven, 19 Dec 2026): a member's event is an announcement. People attend by contacting the host; THE NET signs nobody up.
  const member = e?.networkEvent === false;
  // Click test P2-M03: a published event whose end time has passed is over; sign-up and invites close, as on the website (P2-W02).
  const ended = !!e && Date.parse(e.endsAt ?? e.startsAt) <= Date.now();
  const open = e?.status === 'published' && !ended;
  // Website RR-228 (full audit A-W02): a published or completed event that has ended says so for everyone, tells a registered member what they did, and points to the calendar.
  const over = !!e && ['published', 'completed'].includes(e.status) && ended;
  const host = data?.host ?? null; const cohosts = data?.cohosts ?? [];
  const hostName = e?.organizerName ?? '';
  const joinNames = (xs: string[]) => xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')}${t.evAnd}${xs[xs.length - 1]}`;
  const answerLabel = (r: string) => r === 'going' ? t.imIn : r === 'maybe' ? t.maybe : r === 'declined' ? t.cantMakeIt : r;
  // One visit to a published event page for the host's Event results (website RR-156, POST /v1/pages/views kind event); the host's own people are not counted.
  const counted = e && (e.status === 'published' || e.status === 'completed') ? e.id : null;
  useEffect(() => { if (counted) api('/v1/pages/views', { body: { kind: 'event', eventId: counted } }).catch(() => {}); }, [counted]);
  const free = data ? data.tickets.filter(x => x.priceCents === 0) : [];
  const paidOnly = !!data && data.tickets.length > 0 && !free.length;
  const rsvp = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await api<{ status: string; paymentRequired: boolean }>(`/v1/events/${id}/register`, { body: { ticketTypeId: free[0]?.id, quantity: 1, policyAccepted: true, followupConsent: followup, idempotencyKey: `m-${id}-${me!.user.id}`.slice(0, 80), ...(partnerRef ? { ref: partnerRef } : {}), ...(partnerRef && partner && partnerFollowup ? { partnerFollowupConsent: true } : {}) } });
      setMsg(r.paymentRequired ? { tone: 'info', text: t.paymentWebsite } : { tone: 'ok', text: r.status === 'waitlisted' ? t.waitlisted : r.status === 'confirmed' ? t.registeredDoor : t.registered });
      reload();
    } catch (err) { setMsg({ tone: 'error', text: errorText(err, t) }); } finally { setBusy(false); }
  };
  const answer = (response: 'going' | 'declined') => async () => {
    setMsg(null);
    try { await api(`/v1/events/invites/${data!.myInvite!.id}/respond`, { body: { response, ...(response === 'going' && !member ? { followupConsent: followup } : {}) } });
      setMsg({ tone: 'ok', text: member && response === 'going' ? `${t.answerSaved} ${t.evAttend}` : t.answerSaved }); reload(); }
    catch (err) { setMsg({ tone: 'error', text: errorText(err, t) }); }
  };
  // A member cancels their own registration (POST /v1/events/registrations/:id/cancel); the API frees the seat for the waitlist and requests any refund.
  const cancelReg = async () => {
    setMsg(null); setConfirming(false);
    try { const r = await api<{ refundRequested: boolean }>(`/v1/events/registrations/${data!.myRegistration!.id}/cancel`, { body: {} }); setMsg({ tone: 'ok', text: r.refundRequested ? t.refundRequested : t.registrationCanceled }); reload(); }
    catch (err) { setMsg({ tone: 'error', text: errorText(err, t) }); }
  };
  const consentRow = (value: boolean, set: (v: boolean) => void, label: string, testID: string) => <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 6 }}>
    <Switch testID={testID} value={value} onValueChange={set} trackColor={{ true: color.gold500 }} accessibilityLabel={label} />
    <Text style={{ flex: 1, color: color.ink }}>{label}</Text>
  </View>;
  return (
    <Screen testID="event" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Stack.Screen options={{ title: e?.title ?? t.events }} />
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {e ? <>
        <Eyebrow>{kindLabel(t, e.kind)}</Eyebrow>
        {e.networkEvent !== undefined ? <P muted style={{ fontSize: 13 }} testID="event-eyebrow">{`${member ? t.evMemberEvent : t.evNetEvent} · ${t.evHostedBy.replace('{host}', hostName)}${cohosts.length ? `${t.evWith}${joinNames(cohosts.map(c => c.name))}` : ''}`}</P> : null}
        <H1>{e.title}</H1>
        {me ? <SaveButton kind="event" refId={e.id} testID="event-save" /> : null}
        <P testID="event-like-this" accessibilityRole="link" onPress={() => router.push({ pathname: '/like-this', params: { kind: 'event', id: e.id } })}>{t.likeThis}</P>
        {e.status === 'canceled' ? <Notice tone="error" testID="event-canceled-notice">{t.eventCanceled}{e.canceledReason ? ` ${e.canceledReason}` : ''}</Notice> : null}
        <Card>
          <P><Text style={{ fontWeight: '700' }}>{t.when}: </Text>{dateTime(e.startsAt, locale, e.timeZone)}</P>
          <P><Text style={{ fontWeight: '700' }}>{t.where}: </Text>{[e.venueName, e.address].filter(Boolean).join(', ') || (e.hasVirtualLink ? t.virtual : '')}</P>
          {e.organizerName ? <P><Text style={{ fontWeight: '700' }}>{t.host}: </Text><Text style={{ color: color.gold700 }} onPress={() => e.organizerSlug && router.push(`/m/${e.organizerSlug}`)}>{e.organizerName}</Text></P> : null}
          {me?.businesses.some(b => b.slug === e.organizerSlug) ? <Button small kind="line" title={t.manageEvent} onPress={() => router.push(`/business/host/${e.id}`)} testID="event-manage" /> : null}
          {!member && e.spotsLeft != null ? <P muted>{e.spotsLeft} {t.spotsLeft}</P> : null}
          {e.virtualUrl?.startsWith('https://') ? <Button kind="line" small title={t.virtual} onPress={() => Linking.openURL(e.virtualUrl!)} /> : null}
        </Card>
        {e.description ? <P>{e.description}</P> : null}
        {partner ? <P style={{ fontSize: 14 }} testID="shared-by" accessibilityRole="link" onPress={() => router.push(`/m/${partner.partner.slug}`)}>{t.sharedBy.replace('{name}', partner.partner.name)}</P> : null}
        {cohosts.length ? <Card testID="cohosts"><P style={{ fontWeight: '700' }}>{t.cohTitle}</P>{cohosts.map(c => <P key={c.businessId} testID="cohost" accessibilityRole="link" style={{ textDecorationLine: c.slug ? 'underline' : 'none' }} onPress={() => c.slug && router.push(`/m/${c.slug}`)}>{c.name}</P>)}</Card> : null}
        {member && !over ? (open ? <Card testID="contact-host">
          <H2>{host?.attendLine ?? t.evAttend}</H2>
          <P muted style={{ fontSize: 13 }}>{t.evPanel.replace('{host}', hostName)}</P>
          {host?.contact && Object.values(host.contact).some(Boolean) ? <View testID="host-contact">
            {host.contact.personName ? <P><Text style={{ fontWeight: '700' }}>{`${t.pcContact}: `}</Text>{`${host.contact.personName}${host.contact.personTitle ? `, ${host.contact.personTitle}` : ''}`}</P> : null}
            {host.contact.phone ? <P><Text style={{ fontWeight: '700' }}>{`${t.pcPhone}: `}</Text><Text accessibilityRole="link" testID="host-phone" style={{ textDecorationLine: 'underline' }} onPress={() => Linking.openURL(`tel:${host.contact!.phone!.replace(/[^0-9+]/g, '')}`)}>{host.contact.phone}</Text></P> : null}
            {host.contact.email ? <P><Text style={{ fontWeight: '700' }}>{`${t.pcEmail}: `}</Text><Text accessibilityRole="link" testID="host-email" style={{ textDecorationLine: 'underline' }} onPress={() => Linking.openURL(`mailto:${host.contact!.email}?subject=${encodeURIComponent(e.title)}`)}>{host.contact.email}</Text></P> : null}
            {host.contact.address ? <P><Text style={{ fontWeight: '700' }}>{`${t.pcAddress}: `}</Text>{host.contact.address}</P> : null}
            {host.contact.hours ? <P><Text style={{ fontWeight: '700' }}>{`${t.pcHours}: `}</Text>{host.contact.hours}</P> : null}
          </View> : <P style={{ fontSize: 14 }} testID="host-contact-none">{me ? t.evNoContactMember : t.evNoContactGuest}</P>}
          {tagList(host?.socialHandles ?? undefined).length ? <P style={{ fontSize: 14 }} testID="host-socials">{tagList(host!.socialHandles ?? undefined).map((x, n) => <React.Fragment key={x.platform}>{n ? ' · ' : ''}<Text accessibilityRole="link" style={{ textDecorationLine: 'underline' }} onPress={() => Linking.openURL(handleUrl(x.platform, x.handle))}>{x.label}</Text></React.Fragment>)}</P> : null}
          {e.organizerSlug ? <Button kind="gold" title={t.evMessageHost.replace('{host}', hostName)} onPress={() => router.push(`/m/${e.organizerSlug}`)} testID="message-host" /> : null}
          {data!.myInvite?.response ? <P muted style={{ fontSize: 13 }} testID="my-answer">{t.evToldHost.replace('{a}', answerLabel(data!.myInvite.response))}</P> : null}
        </Card> : null) : null}
        {!member && !over && data!.tickets.length ? <Card>{data!.tickets.map(x => <P key={x.id} testID="ticket-type">{[x.name, x.priceCents ? money(x.priceCents, locale) : t.evTkFree, x.remaining != null ? t.evTkLeft.replace('{n}', String(x.remaining)) : '', x.membersOnly ? t.membersOnly : ''].filter(Boolean).join(' · ')}</P>)}</Card> : null}
        {!member && data!.policies.refund ? <P muted style={{ fontSize: 13 }}>{data!.policies.refund}</P> : null}
        {!member && !over && data!.policies.cancellation && !(open && me && !data!.myRegistration && !paidOnly) ? <P muted style={{ fontSize: 13 }}>{`${t.policyLabel}: ${data!.policies.cancellation}`}</P> : null}
        {over ? <Notice testID="event-ended"><Text style={{ fontWeight: '700' }}>{t['stm_event_completed']}</Text>{' '}
          {data!.myRegistration && ['confirmed', 'waitlisted'].includes(data!.myRegistration.status) ? (data!.myRegistration.checked_in_at ? `${t.evWasCheckedIn} ` : data!.myRegistration.status === 'confirmed' ? `${t.evWasRegistered} ` : '') : ''}
          <Text accessibilityRole="link" testID="event-ended-calendar" style={{ textDecorationLine: 'underline' }} onPress={() => router.push('/events')}>{t.evSeeComing}</Text>.</Notice> : null}
        {msg ? <Notice tone={msg.tone} testID="rsvp-result">{msg.text}</Notice> : null}
        {data!.myInvite && !data!.myInvite.response && open ? <Card testID="event-invite">
          <P>{t.youWereInvited}</P>
          {member ? <P muted style={{ fontSize: 13 }} testID="invite-contact-host">{t.evAttend}</P> : consentRow(followup, setFollowup, t.fuConsent, 'invite-followup')}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button small title={t.imIn} onPress={answer('going')} testID="event-invite-going" />
            <Button small kind="line" title={t.cantMakeIt} onPress={answer('declined')} testID="event-invite-decline" />
          </View>
        </Card> : null}
        {data!.myRegistration ? <>
            {over ? null : <Notice tone="ok" testID="rsvp-status">{data!.myRegistration.status === 'waitlisted' ? t.waitlisted : data!.myRegistration.status === 'confirmed' ? t.registeredDoor : t.registered}</Notice>}
            {data!.myRegistration.status === 'confirmed' && e.status !== 'canceled' ? <MyTicket key={data!.myRegistration.id} eventId={e.id} /> : null}
            {data!.myRegistration.checked_in_at ? <EventSurvey eventId={e.id} /> : null}
            <MeetingContribute eventId={e.id} />
            {e.status !== 'canceled' && !data!.myRegistration.checked_in_at && new Date(e.startsAt).getTime() > Date.now() ? confirming ? <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button small kind="danger" title={t.confirmCancelRegistration} onPress={cancelReg} testID="reg-cancel-confirm" />
              <Button small kind="line" title={t.keepRegistration} onPress={() => setConfirming(false)} testID="reg-cancel-keep" />
            </View> : <Button small kind="line" title={t.cancelRegistration} onPress={() => setConfirming(true)} testID="reg-cancel" /> : null}
          </>
          : member || over ? null : open && me ? (paidOnly ? <>
            <Notice>{t.paymentWebsite}</Notice>
            <Button kind="line" title={t.open} onPress={() => Linking.openURL(`${WEB_URL}/events/${e.id}`)} />
          </> : <>
            {data!.policies.cancellation ? <>
              <P style={{ fontSize: 13 }} testID="cancel-policy">{`${t.policyLabel}: ${data!.policies.cancellation}`}</P>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 8 }}>
                <Switch testID="policy-accept" value={accept} onValueChange={setAccept} trackColor={{ true: color.gold500 }} accessibilityLabel={t.policyRead} />
                <Text style={{ flex: 1, color: color.ink }}>{t.policyRead}</Text>
              </View>
            </> : null}
            {consentRow(followup, setFollowup, t.fuConsent, 'followup-consent')}
            {partner ? consentRow(partnerFollowup, setPartnerFollowup, t.partnerConsent.replace('{name}', partner.partner.name).replace('{text}', partner.consentText), 'partner-followup-consent') : null}
            <Button testID="rsvp" title={t.register} disabled={!!data!.policies.cancellation && !accept} busy={busy} onPress={rsvp} />
          </>) : !me && !member && open ? <Button title={t.signIn} onPress={() => router.push('/sign-in')} /> : null}
        {recapOpen(e) ? <EventRecapPanel eventId={e.id} /> : null}
        {over ? null : <Button kind="line" title={t.addCalendar} testID="add-calendar" onPress={() => Linking.openURL(url(`/v1/events/${e.id}/calendar.ics`))} />}
      </> : null}
    </Screen>
  );
}
