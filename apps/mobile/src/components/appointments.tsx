import React, { useState } from 'react';
import { View, Linking } from 'react-native';
import { router } from 'expo-router';
import { P, H2, Card, Field, Button, Notice, Chip, Row, LoadState } from './ui';
import { api, authHeaders, url, ApiError } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';
import { dateTime, day, zonedIso } from '../lib/format';
import { saveBytes } from '../lib/files';

// Appointments with CRM contacts and the member record on a linked contact, the same as the website (RR-114, /v1/crm/:biz/appointments).
// Times are typed and shown in Central time. A scheduled appointment can be edited or marked held, no-show or canceled; closed ones stay.
export type Appointment = { id: string; contactId: string; contactName: string | null; title: string; startsAt: string; durationMin: number; mode: string; location: string | null; videoUrl: string | null; notes: string | null; status: string };
const MODES = ['in_person', 'phone', 'video'];
class LocalProblem extends Error {}

/** A moment as the Central date (YYYY-MM-DD) and time (HH:MM) a person would type. */
export function centralParts(iso: string): { date: string; time: string } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(iso)).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

type Form = { title: string; date: string; time: string; duration: string; mode: string; location: string; videoUrl: string; notes: string };
function useForm(init: Form) {
  const [f, setF] = useState(init);
  return { f, setF, reset: () => setF(init) };
}
function body(f: Form, t: Record<string, string>) {
  if (!f.title.trim()) throw new LocalProblem(t.capNeedTitle!);
  const startsAt = zonedIso(f.date, f.time);
  if (!startsAt) throw new LocalProblem(t.capBadWhen!);
  const durationMin = /^\d+$/.test(f.duration.trim()) ? Number(f.duration.trim()) : NaN;
  if (!(durationMin >= 5 && durationMin <= 480)) throw new LocalProblem(t.capBadLength!);
  if (f.videoUrl.trim() && !/^https:\/\/\S+$/.test(f.videoUrl.trim())) throw new LocalProblem(t.capBadVideo!);
  return { title: f.title.trim(), startsAt, durationMin, mode: f.mode, location: f.location.trim(), videoUrl: f.videoUrl.trim(), notes: f.notes.trim() };
}

function FormFields({ f, setF, prefix }: { f: Form; setF: (f: Form) => void; prefix: string }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  return <>
    <Field label={t.capTitleField} value={f.title} onChangeText={v => setF({ ...f, title: v })} maxLength={160} testID={`${prefix}-title`} />
    <Field label={t.capDate} value={f.date} onChangeText={v => setF({ ...f, date: v })} placeholder="YYYY-MM-DD" maxLength={10} testID={`${prefix}-date`} />
    <Field label={t.capTime} value={f.time} onChangeText={v => setF({ ...f, time: v })} placeholder="HH:MM" maxLength={5} testID={`${prefix}-time`} />
    <Field label={t.capLength} value={f.duration} onChangeText={v => setF({ ...f, duration: v })} keyboardType="number-pad" maxLength={3} testID={`${prefix}-length`} />
    <P muted style={{ fontSize: 13 }}>{t.capType}</P>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
      {MODES.map(m => <Chip key={m} label={tx[`capMode_${m}`] ?? m} active={f.mode === m} onPress={() => setF({ ...f, mode: m })} testID={`${prefix}-mode-${m}`} />)}
    </View>
    <Field label={t.capWhere} value={f.location} onChangeText={v => setF({ ...f, location: v })} maxLength={300} testID={`${prefix}-location`} />
    <Field label={t.capVideo} value={f.videoUrl} onChangeText={v => setF({ ...f, videoUrl: v })} autoCapitalize="none" keyboardType="url" maxLength={500} testID={`${prefix}-video`} />
    <Field label={t.capNotes} value={f.notes} onChangeText={v => setF({ ...f, notes: v })} multiline maxLength={2000} testID={`${prefix}-notes`} />
  </>;
}

export function AppointmentRow({ a, biz, onChange, showContact, canEdit }: { a: Appointment; biz: string; onChange: () => void; showContact?: boolean; canEdit: boolean }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const cp = centralParts(a.startsAt);
  const ed = useForm({ title: a.title, date: cp.date, time: cp.time, duration: String(a.durationMin), mode: a.mode, location: a.location ?? '', videoUrl: a.videoUrl ?? '', notes: a.notes ?? '' });
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null); const [busy, setBusy] = useState<string | null>(null);
  const base = `/v1/crm/${biz}/appointments/${a.id}`;
  const run = async (key: string, fn: () => Promise<unknown>) => {
    setMsg(null); setBusy(key);
    try { await fn(); setOpen(false); onChange(); } catch (e) { setMsg({ tone: 'error', text: e instanceof LocalProblem ? e.message : errorText(e, t) }); } finally { setBusy(null); }
  };
  const ics = async () => {
    setMsg(null);
    try {
      const r = await fetch(url(`${base}/ics`), { headers: await authHeaders() });
      if (!r.ok) throw new ApiError(r.status, 'download_failed', '');
      await saveBytes(`appointment-${a.id.slice(0, 8)}.ics`, new Uint8Array(await r.arrayBuffer()), 'text/calendar');
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  return (
    <Card testID="appointment">
      <P style={{ fontWeight: '700' }}>{`${a.title}, ${tx[`capSt_${a.status}`] ?? a.status}`}</P>
      <P muted style={{ fontSize: 13 }} testID="ap-when">{`${dateTime(a.startsAt, locale)} ${t.capCentral}, ${t.capMinutes.replace('{n}', String(a.durationMin))}, ${tx[`capMode_${a.mode}`] ?? a.mode}${a.location ? `, ${a.location}` : ''}`}</P>
      {showContact ? <P style={{ fontSize: 13 }} testID="ap-contact" onPress={() => router.push(`/business/contact/${a.contactId}`)} accessibilityRole="link">{a.contactName ?? t.capContact}</P> : null}
      {a.videoUrl ? <P style={{ fontSize: 13 }} accessibilityRole="link" onPress={() => Linking.openURL(a.videoUrl!)} testID="ap-video">{t.capVideoLink}</P> : null}
      {a.notes ? <P style={{ fontSize: 13 }}>{a.notes}</P> : null}
      {msg ? <Notice tone={msg.tone} testID="ap-error">{msg.text}</Notice> : null}
      <Row style={{ gap: 8, flexWrap: 'wrap' }}>
        <Button small kind="line" title={t.capIcs} onPress={ics} testID="ap-ics" />
        {canEdit && a.status === 'scheduled' ? <>
          <Button small kind="line" title={open ? t.capClose : t.capEdit} onPress={() => setOpen(o => !o)} testID="ap-edit" />
          {(['held', 'no_show', 'canceled'] as const).map(s => <Button key={s} small kind="line" title={tx[`capMark_${s}`] ?? s} busy={busy === s}
            onPress={() => run(s, () => api(base, { method: 'PATCH', body: { status: s } }))} testID={`ap-mark-${s}`} />)}
        </> : null}
      </Row>
      {open ? <View testID="ap-edit-form" style={{ marginTop: 8 }}>
        <FormFields f={ed.f} setF={ed.setF} prefix="ape" />
        <Button title={t.capSave} busy={busy === 'save'} onPress={() => run('save', () => api(base, { method: 'PATCH', body: body(ed.f, tx) }))} testID="ape-save" />
      </View> : null}
    </Card>
  );
}

export function NewAppointment({ biz, contactId, onDone }: { biz: string; contactId: string; onDone: () => void }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const nf = useForm({ title: '', date: '', time: '', duration: '30', mode: 'in_person', location: '', videoUrl: '', notes: '' });
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const add = async () => {
    setMsg(null); setBusy(true);
    try { await api(`/v1/crm/${biz}/appointments`, { body: { contactId, ...body(nf.f, tx) } }); nf.reset(); setMsg({ tone: 'ok', text: t.capAdded }); onDone(); }
    catch (e) { setMsg({ tone: 'error', text: e instanceof LocalProblem ? e.message : errorText(e, t) }); } finally { setBusy(false); }
  };
  return (
    <Card testID="ap-new">
      <H2>{t.capNew}</H2>
      {msg ? <Notice tone={msg.tone} testID="ap-new-msg">{msg.text}</Notice> : null}
      <FormFields f={nf.f} setF={nf.setF} prefix="apn" />
      <Button title={t.capAdd} busy={busy} onPress={add} testID="apn-add" />
    </Card>
  );
}

/** A contact's appointments, the new appointment form, and its member record when the contact is a member. */
export function ContactAppointments({ biz, contactId, canEdit }: { biz: string; contactId: string; canEdit: boolean }) {
  const { t } = useI18n();
  const list = useLoad(() => api<{ appointments: Appointment[] }>(`/v1/crm/${biz}/appointments?when=all&contactId=${contactId}`).then(r => r.appointments), [biz, contactId]);
  return (
    <View testID="contact-appointments">
      <MemberRecord biz={biz} contactId={contactId} />
      <H2>{t.capTitle}</H2>
      <LoadState loading={list.loading} error={list.error} onRetry={list.reload} hasData={!!list.data} />
      {list.data && !list.data.length ? <P muted>{t.capNoneContact}</P> : null}
      {list.data?.map(a => <AppointmentRow key={a.id} a={a} biz={biz} onChange={list.reload} canEdit={canEdit} />)}
      {canEdit ? <NewAppointment biz={biz} contactId={contactId} onDone={list.reload} /> : null}
    </View>
  );
}

export function AppointmentsTab({ biz, when: initial, canEdit }: { biz: string; when?: string; canEdit: boolean }) {
  const { t } = useI18n();
  const [w, setW] = useState<'upcoming' | 'past'>(initial === 'past' ? 'past' : 'upcoming');
  const list = useLoad(() => api<{ appointments: Appointment[] }>(`/v1/crm/${biz}/appointments?when=${w}`).then(r => r.appointments), [biz, w]);
  return (
    <View testID="crm-appointments">
      <Row style={{ gap: 8, marginBottom: 8 }}>
        <Chip label={t.capUpcoming} active={w === 'upcoming'} onPress={() => setW('upcoming')} testID="ap-upcoming" />
        <Chip label={t.capPast} active={w === 'past'} onPress={() => setW('past')} testID="ap-past" />
      </Row>
      <P muted style={{ fontSize: 13 }}>{t.capTabNote}</P>
      <LoadState loading={list.loading} error={list.error} onRetry={list.reload} hasData={!!list.data} />
      {list.data && !list.data.length ? <P muted testID="ap-none">{w === 'past' ? t.capNonePast : t.capNoneUpcoming}</P> : null}
      {list.data?.map(a => <AppointmentRow key={a.id} a={a} biz={biz} onChange={list.reload} showContact canEdit={canEdit} />)}
    </View>
  );
}

type Record_ = { linked: false } | { linked: true; membership: string; events: { id: string; title: string; startsAt: string; status: string; checkedInAt: string | null }[];
  posts: { count: number; recent: { excerpt: string }[] }; discussions: { count: number; replies: number; recent: { title: string }[] }; communities: { name: string }[];
  inquiries: { listing: string | null; kind: string; status: string; createdAt: string }[];
  duesGrace?: { business: string; pastDueSince: string; lastDay: string }[];
  classroom?: { lessonsCompleted: number; courses: { certificateNo: string; title: string | null; completedAt: string }[] } };

/** What the signed-in member can already see about a contact who is a member (read under their own row security). */
export function MemberRecord({ biz, contactId }: { biz: string; contactId: string }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const r = useLoad(() => api<Record_>(`/v1/crm/${biz}/contacts/${contactId}/member-record`), [biz, contactId]);
  if (r.error) return <Notice tone="error">{errorText(r.error, t)}</Notice>;
  const m = r.data;
  if (!m || !m.linked) return null;
  const human = (s: string) => tx[`cmrS_${s}`] ?? s.replace(/_/g, ' ');
  return (
    <Card testID="member-record">
      <H2>{t.cmrTitle}</H2>
      <P style={{ fontSize: 13 }} testID="mr-membership">{`${t.cmrMembership} ${m.membership === 'in_good_standing' ? t.cmrGood : t.cmrNotGood}`}</P>
      <P style={{ fontSize: 13 }} testID="mr-events">{`${t.cmrEvents} ${m.events.length ? m.events.map(e => `${e.title} (${day(e.startsAt.slice(0, 10), locale)}, ${e.checkedInAt ? t.cmrCheckedIn : human(e.status)})`).join('; ') : t.cmrNoEvents}`}</P>
      <P style={{ fontSize: 13 }} testID="mr-posts">{`${t.cmrPosts} ${m.posts.count}${m.posts.recent.length ? `. ${t.cmrLatest} ${m.posts.recent[0]!.excerpt}` : ''}`}</P>
      <P style={{ fontSize: 13 }} testID="mr-discussions">{`${t.cmrDiscussions} ${t.cmrTopics.replace('{n}', String(m.discussions.count)).replace('{r}', String(m.discussions.replies))}${m.discussions.recent.length ? `. ${t.cmrLatest} ${m.discussions.recent[0]!.title}` : ''}`}</P>
      <P style={{ fontSize: 13 }} testID="mr-communities">{`${t.cmrCommunities} ${m.communities.length ? m.communities.map(c => c.name).join(', ') : t.cmrNone}`}</P>
      <P style={{ fontSize: 13 }} testID="mr-inquiries">{`${t.cmrInquiries} ${m.inquiries.length ? m.inquiries.map(i => `${i.listing ?? t.cmrListing} (${human(i.kind)}, ${human(i.status)}, ${day(i.createdAt.slice(0, 10), locale)})`).join('; ') : t.cmrNone}`}</P>
      {m.duesGrace?.length ? <P style={{ fontSize: 13 }} testID="mr-grace">{`${t.cmrDues} ${m.duesGrace.map(g => `${g.business}: ${t.mbsGraceRow.replace('{since}', day(g.pastDueSince, locale)).replace('{last}', day(g.lastDay, locale))}`).join('; ')}`}</P> : null}
      {m.classroom ? <P style={{ fontSize: 13 }} testID="mr-classroom">{`${t.cmrClassroom} ${t.cmrLessons.replace('{n}', String(m.classroom.lessonsCompleted))}, ${m.classroom.courses.length ? `${t.cmrCourses} ${m.classroom.courses.map(c => `${c.title ?? t.cmrCourse} (${day(c.completedAt.slice(0, 10), locale)}, ${t.cmrCertificate} ${c.certificateNo})`).join('; ')}` : t.cmrNoCourses}`}</P> : null}
    </Card>
  );
}
