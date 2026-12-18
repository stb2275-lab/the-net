import React, { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, P, H1, H2, Chip, Row, LoadState, Card, Button, Field, Notice, Eyebrow, ListItem } from '../../../src/components/ui';
import { api } from '../../../src/lib/api';
import { useLoad } from '../../../src/lib/useLoad';
import { useI18n } from '../../../src/lib/i18n';
import { errorText } from '../../../src/lib/errors';
import { dateTime } from '../../../src/lib/format';
import { kindLabel, statusLabel, rsvpLabel } from '../../../src/lib/events';
import type { EventRow } from '../../../src/lib/types';
import { useSession } from '../../../src/lib/session';
import { WebsitePartners } from '../../../src/components/eventpartners';
import { EventResults } from '../../../src/components/eventresults';
import { HostSteps, DoorList, FollowUp, type HostAttendee } from '../../../src/components/hostguide';
import { AfterEvent } from '../../../src/components/eventafter';
import { StatusBox, EditDetails, type EditableEvent } from '../../../src/components/eventedit';

type Summary = { invited: number; going: number; maybe: number; declined: number; noResponse: number };
type Attendee = HostAttendee & { waitlistPosition: number | null };
type PartnerRow = { status: string; links: { registrations: number }[] };
type Industry = { id: number; name: string; parentId: number | null };
const AUD = ['network', 'industry', 'city', 'followers', 'attendees_of_past'] as const;

// Manage an event I host: publish, invite, remind, see the RSVP list and cancel. Mirrors the website's portal Events manage view
// (apps/web/app/portal/events/page.tsx Manage) on the same endpoints; the API checks that the member is a host for every call.
export default function HostEvent() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale } = useI18n();
  const { business } = useSession();
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [aud, setAud] = useState<(typeof AUD)[number]>('network');
  const [city, setCity] = useState(''); const [industryId, setIndustryId] = useState<number | null>(null); const [note, setNote] = useState('');
  const [reason, setReason] = useState(''); const [series, setSeries] = useState(false);
  const { data, error, loading, offline, reload } = useLoad(async () => {
    const [ev, sum, att, prt] = await Promise.all([api<{ event: EventRow & EditableEvent & { seriesId: string | null } }>(`/v1/events/${id}`),
      api<Summary>(`/v1/events/${id}/invites/summary`), api<{ attendees: Attendee[] }>(`/v1/events/${id}/attendees`),
      api<{ partners: PartnerRow[] }>(`/v1/event-partners/events/${id}`).then(r => r.partners).catch(() => [] as PartnerRow[])]);
    const partners = { approved: prt.filter(p => p.status === 'approved').length, invited: prt.filter(p => p.status === 'invited').length,
      regs: prt.reduce((n, p) => n + p.links.reduce((m, l) => m + l.registrations, 0), 0) };
    return { e: ev.event, sum, att: att.attendees, partners };
  }, [id], `host-${id}`);
  const ind = useLoad(() => api<{ industries: Industry[] }>(`/v1/industries?locale=${locale}`).then(r => r.industries.filter(x => !x.parentId)), [locale], `industries-${locale}`);
  const act = (f: () => Promise<string>) => async () => { setMsg(null); try { setMsg({ tone: 'ok', text: await f() }); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } };
  const publish = act(async () => (await api<{ status: string }>(`/v1/events/${id}/publish`, { body: {} })).status === 'published' ? t.eventPublished : t.submittedForApproval);
  const invite = act(async () => {
    const r = await api<{ sent: number; alreadyInvitedOrOptedOut: number }>(`/v1/events/${id}/invites`, { body: { audience: aud, city: aud === 'city' ? city.trim() : undefined,
      industryId: aud === 'industry' ? industryId ?? undefined : undefined, note: note.trim() || undefined } });
    setNote('');
    return t.invitesResult.replace('{sent}', String(r.sent)).replace('{skipped}', String(r.alreadyInvitedOrOptedOut));
  });
  // Door check-in by name (website RR-162, POST /v1/events/:id/attendees/:regId/check-in): no ticket scan needed.
  const [checking, setChecking] = useState<string | null>(null);
  const checkIn = async (a: HostAttendee) => { setChecking(a.id); setMsg(null); try { await api(`/v1/events/${id}/attendees/${a.id}/check-in`, { body: {} }); reload(); } catch (err) { setMsg({ tone: 'error', text: errorText(err, t) }); } finally { setChecking(null); } };
  const remind = act(async () => { await api(`/v1/ecosystem/events/${id}/remind`, { body: {} }); return t.reminderSent; });
  const cancel = act(async () => { await api(`/v1/events/${id}/cancel`, { body: { reason: reason.trim(), wholeSeries: series } }); setReason(''); return t.eventCanceledOk; });
  const e = data?.e;
  const live = e && !['canceled', 'completed'].includes(e.status);
  return (
    <Screen testID="host-event" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {e ? <>
        <Eyebrow>{`${kindLabel(t, e.kind)} · ${statusLabel(t, e.status)}`}</Eyebrow>
        <H1>{e.title}</H1>
        <P muted testID="host-status">{`${dateTime(e.startsAt, locale, e.timeZone)} · ${e.venueName ?? t.virtual} · ${statusLabel(t, e.status)}`}</P>
        {msg ? <Notice tone={msg.tone} testID="host-msg">{msg.text}</Notice> : null}
        <StatusBox status={e.status} />
        <HostSteps e={e} sum={data!.sum} att={data!.att} partners={data!.partners} />
        <Row style={{ marginBottom: 12 }}>
          <Chip label={`${t.invited} ${data!.sum.invited}`} onPress={() => {}} testID="sum-invited" />
          <Chip label={`${t.going} ${data!.sum.going}`} active onPress={() => {}} testID="sum-going" />
          <Chip label={`${t.maybe} ${data!.sum.maybe}`} onPress={() => {}} />
          <Chip label={`${t.cantMakeIt} ${data!.sum.declined}`} onPress={() => {}} />
          <Chip label={`${t.noAnswer} ${data!.sum.noResponse}`} onPress={() => {}} testID="sum-waiting" />
        </Row>
        {e.status === 'draft' ? <Button title={t.publish} onPress={publish} testID="host-publish" /> : null}
        <Button kind="line" title={t.viewEventPage} onPress={() => router.push(`/events/${e.id}`)} testID="host-view" />
        {e.status === 'published' ? <Card testID="host-invites">
          <H2>{t.sendInvites}</H2>
          <P muted style={{ fontSize: 13 }}>{t.inviteWho}</P>
          <Row style={{ marginBottom: 8 }}>{AUD.map(a => <Chip key={a} label={{ network: t.audNetwork, industry: t.audIndustry, city: t.audCity, followers: t.audFollowers, attendees_of_past: t.audPast }[a]}
            active={aud === a} onPress={() => setAud(a)} testID={`aud-${a}`} />)}</Row>
          {aud === 'city' ? <Field label={t.inviteCity} value={city} onChangeText={setCity} maxLength={80} testID="invite-city" /> : null}
          {aud === 'industry' ? <Row style={{ marginBottom: 8 }}>{ind.data?.map(x => <Chip key={x.id} label={x.name} active={industryId === x.id} onPress={() => setIndustryId(x.id)} testID="invite-industry" />)}</Row> : null}
          <Field label={t.inviteNote} value={note} onChangeText={setNote} maxLength={280} testID="invite-note" />
          <P muted style={{ fontSize: 13 }}>{t.invitesNote}</P>
          <Button title={t.sendInvites} disabled={(aud === 'city' && !city.trim()) || (aud === 'industry' && !industryId)} onPress={invite} testID="invite-send" />
          {data!.sum.noResponse > 0 ? <>
            <Button kind="line" title={`${t.remindWaiting} (${data!.sum.noResponse})`} onPress={remind} testID="invite-remind" />
            <P muted style={{ fontSize: 13 }}>{t.remindNote}</P>
          </> : null}
        </Card> : live ? <Card testID="invite-closed">
          <H2>{t.sendInvites}</H2>
          <P muted>{t.invitesClosed}</P>
        </Card> : null}
        {live ? <EditDetails key={`${e.id}-${e.status}-${e.visibility}-${e.startsAt}`} e={e} onSaved={reload} onMsg={setMsg} /> : null}
        <Card testID="host-rsvps">
          <H2>{t.rsvpList}</H2>
          {data!.att.length ? data!.att.map(a => <ListItem key={a.id} testID="rsvp-row" title={`${a.name ?? ''}${a.business ? `, ${a.business}` : ''}`}
            subtitle={`${rsvpLabel(t, a.status)}${a.waitlistPosition ? ` ${a.waitlistPosition}` : ''}${a.quantity > 1 ? ` · ${a.quantity}` : ''}`} />) : <P muted testID="rsvp-empty">{t.noRegistrations}</P>}
        </Card>
        <DoorList att={data!.att} onCheckIn={checkIn} busy={checking} />
        <FollowUp att={data!.att} />
        <AfterEvent eventId={e.id} />
        <EventResults id={e.id} />
        <WebsitePartners eventId={e.id} visibility={e.visibility} status={e.status} hostBiz={business?.id} />
        {live ? <Card testID="host-cancel">
          <H2>{t.cancelEvent}</H2>
          <Field label={t.cancelReason} value={reason} onChangeText={setReason} maxLength={1000} testID="host-cancel-reason" />
          {e.seriesId ? <Row style={{ marginBottom: 8 }}><Chip label={t.wholeSeries} active={series} onPress={() => setSeries(!series)} testID="host-cancel-series" /></Row> : null}
          <Button kind="danger" title={t.cancelEvent} disabled={reason.trim().length < 5} onPress={cancel} testID="host-cancel-go" />
        </Card> : null}
      </> : null}
    </Screen>
  );
}
