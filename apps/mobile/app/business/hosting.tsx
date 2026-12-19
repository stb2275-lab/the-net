import React, { useState } from 'react';
import { router } from 'expo-router';
import { Screen, P, Chip, Row, ListItem, LoadState, Card, Button, Field, Notice, H2 } from '../../src/components/ui';
import { HowHosting } from '../../src/components/hostguide';
import { WhoHelp } from '../../src/components/eventedit';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { dateTime, zonedIso } from '../../src/lib/format';
import { EVENT_KINDS, kindLabel, statusLabel } from '../../src/lib/events';
import type { EventRow } from '../../src/lib/types';
import { statusMeaning } from '../../src/lib/statusmeaning';
import { DateTimeField } from '../../src/components/datetimefield';

const TZ = 'America/Chicago';

// Events I host, and the Host an event form. Same fields and rules as the website's portal Events page: the event is saved as a draft
// with one free ticket, the host publishes it on the next screen, and public events wait for THE NET's approval.
export default function Hosting() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ title: '', kind: 'networking', description: '', date: '', start: '', end: '', capacity: '', venueName: '', address: '', virtualUrl: '',
    guestEligibility: 'members_and_guests', visibility: 'members', cancellationPolicy: '', accessibility: '' });
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF(x => ({ ...x, [k]: v }));
  const { data, error, loading, offline, reload } = useLoad(() => api<{ events: (EventRow & { confirmed: number })[] }>('/v1/events?hosting=true&limit=60').then(r => r.events), [], 'hosting');
  const save = async () => {
    setMsg(null);
    const startsAt = zonedIso(f.date, f.start, TZ); const endsAt = zonedIso(f.date, f.end, TZ);
    if (!startsAt || !endsAt) { setMsg({ tone: 'error', text: t.badDateTime }); return; }
    if (new Date(endsAt) <= new Date(startsAt)) { setMsg({ tone: 'error', text: t.endBeforeStart }); return; }
    if (f.guestEligibility === 'public' && f.visibility !== 'public') { setMsg({ tone: 'error', text: t.publicGuestsNeedSite }); return; }
    if (!f.address.trim() && !f.virtualUrl.trim()) { setMsg({ tone: 'error', text: t.needLocation }); return; }
    if (['webinar', 'virtual_meeting'].includes(f.kind) && !f.virtualUrl.trim()) { setMsg({ tone: 'error', text: t.needOnlineLink }); return; }
    const opt = (v: string) => v.trim() || undefined;
    setBusy(true);
    try {
      const r = await api<{ id: string }>('/v1/events', { body: { organizerBusinessId: business!.id, kind: f.kind, title: f.title.trim(), description: f.description.trim(), startsAt, endsAt, timeZone: TZ,
        venueName: opt(f.venueName), address: opt(f.address), virtualUrl: opt(f.virtualUrl), capacity: f.capacity.trim() ? Number(f.capacity) : undefined,
        guestEligibility: f.guestEligibility, visibility: f.visibility, cancellationPolicy: f.cancellationPolicy.trim(), accessibility: opt(f.accessibility) } });
      setOpen(false); reload();
      router.push(`/business/host/${r.id}`);
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  if (!business) return <Screen testID="hosting" edges={['bottom']}><Notice>{t.noBusiness}</Notice></Screen>;
  return (
    <Screen testID="hosting" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      {msg ? <Notice tone={msg.tone} testID="host-result">{msg.text}</Notice> : null}
      {open ? <HowHosting /> : null}
      {open ? <Card testID="host-form">
        <H2>{t.hgCreateHead}</H2>
        <Field label={t.eventTitle} value={f.title} onChangeText={set('title')} maxLength={160} testID="host-title" />
        <P muted style={{ fontSize: 13 }}>{t.eventType}</P>
        <Row style={{ marginBottom: 8 }}>{EVENT_KINDS.map(k => <Chip key={k} label={kindLabel(t, k)} active={f.kind === k} onPress={() => set('kind')(k)} testID={`host-kind-${k}`} />)}</Row>
        <Field label={t.eventDescription} value={f.description} onChangeText={set('description')} multiline maxLength={8000} testID="host-description" />
        <DateTimeField mode="date" label={t.eventDate} value={f.date} onChange={set('date')} testID="host-date" />
        <DateTimeField mode="time" label={t.startTime} value={f.start} onChange={set('start')} testID="host-start" />
        <DateTimeField mode="time" label={t.endTime} value={f.end} onChange={set('end')} testID="host-end" />
        <Field label={t.capacity} value={f.capacity} onChangeText={v => set('capacity')(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={6} testID="host-capacity" />
        <Field label={t.venue} value={f.venueName} onChangeText={set('venueName')} maxLength={160} testID="host-venue" />
        <Field label={t.address} value={f.address} onChangeText={set('address')} maxLength={400} testID="host-address" />
        <Field label={t.onlineLink} value={f.virtualUrl} onChangeText={set('virtualUrl')} autoCapitalize="none" keyboardType="url" maxLength={500} testID="host-online" />
        <P muted style={{ fontSize: 13 }}>{t.whoCanCome}</P>
        <Row style={{ marginBottom: 8 }}>{([['members_only', t.gMembersOnly], ['members_and_guests', t.gMembersGuests], ['public', t.gPublic]] as const).map(([v, l]) =>
          <Chip key={v} label={l} active={f.guestEligibility === v} onPress={() => set('guestEligibility')(v)} testID={`host-guests-${v}`} />)}</Row>
        <P muted style={{ fontSize: 13 }}>{t.whoCanSee}</P>
        <Row style={{ marginBottom: 8 }}>{([['members', t.vMembers], ['public', t.vPublic]] as const).map(([v, l]) =>
          <Chip key={v} label={l} active={f.visibility === v} onPress={() => set('visibility')(v)} testID={`host-vis-${v}`} />)}</Row>
        <WhoHelp />
        <Field label={t.cancellationPolicy} value={f.cancellationPolicy} onChangeText={set('cancellationPolicy')} multiline maxLength={2000} testID="host-cancel-policy" />
        <Field label={t.accessibility} value={f.accessibility} onChangeText={set('accessibility')} maxLength={2000} testID="host-accessibility" />
        <P muted style={{ fontSize: 13 }}>{t.draftNote}</P>
        <Button title={t.saveDraft} busy={busy} disabled={f.title.trim().length < 3 || !f.date || !f.start || !f.end} onPress={save} testID="host-save" />
        <Button kind="line" title={t.cancel} onPress={() => setOpen(false)} />
      </Card> : <Button title={t.hostEvent} onPress={() => setOpen(true)} testID="host-open" />}
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data && !data.length ? <P muted testID="hosting-empty">{t.noHosting}</P> : null}
      {data?.map(e => <ListItem key={e.id} testID="hosting-row" title={e.title}
        subtitle={`${statusLabel(t, e.status)} · ${dateTime(e.startsAt, locale, e.timeZone)} · ${e.confirmed} ${t.registeredCount}`} note={statusMeaning(t, 'event', e.status)} noteTestID="status-meaning" onPress={() => router.push(`/business/host/${e.id}`)} />)}
    </Screen>
  );
}
