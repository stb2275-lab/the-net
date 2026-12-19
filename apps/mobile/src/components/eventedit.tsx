import React, { useState } from 'react';
import { Card, H2, P, Row, Chip, Field, Button } from './ui';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';
import { zonedIso, zonedParts } from '../lib/format';
import { DateTimeField } from './datetimefield';

// Website RR-164: what the two audience choices mean together, under Who can come and Who can see it.
export function WhoHelp({ member }: { member?: boolean }) {
  const { t } = useI18n();
  return <P muted style={{ fontSize: 13 }} testID="who-help">{member ? t.whoHelpMember : t.whoHelp}</P>;
}

// Website RR-164 (E-06, E-07): where the event stands and what the host can do next.
export function StatusBox({ status, member, ended }: { status: string; member?: boolean; ended?: boolean }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  // Website RR-213 (click test P2-W02): a published event whose end time has passed is over, not open for sign-up.
  const st = status === 'published' && ended ? 'ended' : status;
  const text = (member ? tx[`evStM_${st}`] : undefined) ?? tx[`evSt_${st}`];
  return text ? <Card testID="event-status"><P>{text}</P></Card> : null;
}

export type EditableEvent = { id: string; title: string; description: string | null; startsAt: string; endsAt?: string | null; timeZone: string; capacity: number | null;
  venueName: string | null; address: string | null; virtualUrl: string | null; guestEligibility: string; visibility: string; status: string;
  cancellationPolicy: string | null; accessibility: string | null; networkEvent?: boolean };

// Website RR-164 (E-04, E-14): the host changes the details after saving with PATCH /v1/events/:id. Date or place changes are sent to
// everyone registered; a live members event moved to the public site goes back to THE NET for approval.
export function EditDetails({ e, onSaved, onMsg }: { e: EditableEvent; onSaved: () => void; onMsg: (m: { tone: 'ok' | 'error'; text: string } | null) => void }) {
  const { t } = useI18n();
  // Website RR-184: a member event has no seats, no who-can-come and no cancellation policy; changes show on the event page right away.
  const member = e.networkEvent === false;
  const tz = e.timeZone || 'America/Chicago';
  const init = () => {
    const s = zonedParts(e.startsAt, tz); const en = zonedParts(e.endsAt ?? e.startsAt, tz);
    return { title: e.title, description: e.description ?? '', startDate: s.date, start: s.time, endDate: en.date, end: en.time, capacity: e.capacity ? String(e.capacity) : '',
      venueName: e.venueName ?? '', address: e.address ?? '', virtualUrl: e.virtualUrl ?? '', guestEligibility: e.guestEligibility, visibility: e.visibility,
      cancellationPolicy: e.cancellationPolicy ?? '', accessibility: e.accessibility ?? '' };
  };
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(init);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof ReturnType<typeof init>) => (v: string) => setF(x => ({ ...x, [k]: v }));
  const save = async () => {
    onMsg(null);
    const startsAt = zonedIso(f.startDate, f.start, tz); const endsAt = zonedIso(f.endDate, f.end, tz);
    if (!startsAt || !endsAt) { onMsg({ tone: 'error', text: t.badDateTime }); return; }
    if (new Date(endsAt) <= new Date(startsAt)) { onMsg({ tone: 'error', text: t.endBeforeStart }); return; }
    if (!member && f.guestEligibility === 'public' && f.visibility !== 'public') { onMsg({ tone: 'error', text: t.publicGuestsNeedSite }); return; }
    if (f.virtualUrl.trim() && !/^https:\/\//.test(f.virtualUrl.trim())) { onMsg({ tone: 'error', text: t.pfHttps }); return; }
    setBusy(true);
    try {
      const r = await api<{ ok: boolean; status: string }>(`/v1/events/${e.id}`, { method: 'PATCH', body: { title: f.title.trim(), description: f.description, startsAt, endsAt,
        ...(!member && f.capacity ? { capacity: Number(f.capacity) } : {}), venueName: f.venueName.trim(), address: f.address.trim(), ...(f.virtualUrl.trim() ? { virtualUrl: f.virtualUrl.trim() } : {}),
        ...(member ? {} : { guestEligibility: f.guestEligibility, cancellationPolicy: f.cancellationPolicy }), visibility: f.visibility, accessibility: f.accessibility } });
      const saved = member ? t.edSavedMember : t.edSaved;
      onMsg({ tone: 'ok', text: r.status === 'pending_approval' && e.status !== 'pending_approval' ? `${saved} ${t.submittedForApproval}` : saved });
      setOpen(false); onSaved();
    } catch (err) { onMsg({ tone: 'error', text: errorText(err, t) }); } finally { setBusy(false); }
  };
  return (
    <Card testID="edit-details">
      <H2>{t.edTitle}</H2>
      {!open ? <Button small kind="line" title={t.edOpen} onPress={() => { setF(init()); setOpen(true); }} testID="edit-open" /> : <>
        <P muted style={{ fontSize: 13 }} testID="edit-note">{`${member ? t.edNoteMember : t.edNote}${e.visibility === 'members' && e.status === 'published' ? ` ${t.edNotePublic}` : ''}`}</P>
        <Field label={t.eventTitle} value={f.title} onChangeText={set('title')} maxLength={160} testID="edit-title" />
        <Field label={t.eventDescription} value={f.description} onChangeText={set('description')} multiline maxLength={8000} testID="edit-description" />
        <DateTimeField mode="date" label={t.edStartDate} value={f.startDate} onChange={set('startDate')} testID="edit-start-date" />
        <DateTimeField mode="time" label={t.startTime} value={f.start} onChange={set('start')} testID="edit-start" />
        <DateTimeField mode="date" label={t.edEndDate} value={f.endDate} onChange={set('endDate')} testID="edit-end-date" />
        <DateTimeField mode="time" label={t.endTime} value={f.end} onChange={set('end')} testID="edit-end" />
        {member ? null : <Field label={t.capacity} value={f.capacity} onChangeText={v => set('capacity')(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={6} testID="edit-capacity" />}
        <Field label={t.venue} value={f.venueName} onChangeText={set('venueName')} maxLength={160} testID="edit-venue" />
        <Field label={t.address} value={f.address} onChangeText={set('address')} maxLength={400} testID="edit-address" />
        <Field label={t.onlineLink} value={f.virtualUrl} onChangeText={set('virtualUrl')} autoCapitalize="none" keyboardType="url" maxLength={500} testID="edit-online" />
        {member ? null : <>
          <P muted style={{ fontSize: 13 }}>{t.whoCanCome}</P>
          <Row style={{ marginBottom: 8 }}>{([['members_only', t.gMembersOnly], ['members_and_guests', t.gMembersGuests], ['public', t.gPublic]] as const).map(([v, l]) =>
            <Chip key={v} label={l} active={f.guestEligibility === v} onPress={() => set('guestEligibility')(v)} testID={`edit-guests-${v}`} />)}</Row>
        </>}
        <P muted style={{ fontSize: 13 }}>{t.whoCanSee}</P>
        <Row style={{ marginBottom: 8 }}>{([['members', t.vMembers], ['public', t.vPublic]] as const).map(([v, l]) =>
          <Chip key={v} label={l} active={f.visibility === v} onPress={() => set('visibility')(v)} testID={`edit-vis-${v}`} />)}</Row>
        <WhoHelp member={member} />
        {member ? null : <Field label={t.cancellationPolicy} value={f.cancellationPolicy} onChangeText={set('cancellationPolicy')} multiline maxLength={2000} testID="edit-cancel-policy" />}
        <Field label={t.accessibility} value={f.accessibility} onChangeText={set('accessibility')} maxLength={2000} testID="edit-accessibility" />
        <Row>
          <Button title={t.edSave} busy={busy} disabled={f.title.trim().length < 3} onPress={save} testID="edit-save" />
          <Button kind="line" title={t.cancel} onPress={() => setOpen(false)} testID="edit-close" />
        </Row>
      </>}
    </Card>
  );
}
