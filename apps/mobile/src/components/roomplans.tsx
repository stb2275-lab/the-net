import React, { useState } from 'react';
import { Linking, View } from 'react-native';
import { Card, H2, P, Field, Button, Row, Notice, Eyebrow, Chip } from './ui';
import { api, authHeaders, url, ApiError } from '../lib/api';
import { errorText } from '../lib/errors';
import { saveBytes, pickDocument } from '../lib/files';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { dateTime, day, zonedIso } from '../lib/format';

type Meeting = { id: string; title: string; startsAt: string; durationMin: number; place: string | null; videoUrl: string | null; agenda: string | null; status: string; past: boolean;
  scheduledBy: string; myAnswer: string; going: number; notGoing: number; answers: { name: string; business: string | null; answer: string }[]; canCancel: boolean };
type Plans = { milestones: { id: string; title: string; targetOn: string; status: string; reachedBy: string | null; reachedAt: string | null }[];
  meetings: Meeting[]; history: { by: string; action: string; detail: string; at: string }[];
  tasks?: Task[]; people?: { id: string; name: string; business: string | null }[];
  documents?: RoomDoc[]; documentLimit?: number };
type RoomDoc = { id: string; title: string; filename: string; contentType: string; sizeBytes: number; sha256: string; addedBy: string; addedAt: string; canRemove: boolean };
type Task = { id: string; title: string; assignedTo: { id: string; name: string }; mine: boolean; dueOn: string | null; status: string; statusLabel: string; addedBy: string;
  doneBy: string | null; doneAt: string | null; canMark: boolean; canReassign: boolean };
class LocalProblem extends Error {}
const DATE = /^\d{4}-\d{2}-\d{2}$/; const TIME = /^\d{1,2}:\d{2}$/;

// Website RR-130 (C21-0214, C21-0215): a collaboration room's milestones, meetings in Central time and the room history, for people in the room only.
export function RoomPlans({ room }: { room: string }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const base = `/v1/spotlight/rooms/${room}`;
  const { data: p, error, reload } = useLoad(() => api<Plans>(`${base}/plans`), [room]);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [ms, setMs] = useState({ title: '', target: '' });
  const [tk, setTk] = useState<{ title: string; to: string | null; due: string }>({ title: '', to: null, due: '' });
  const [moving, setMoving] = useState<string | null>(null);
  const [docTitle, setDocTitle] = useState('');
  const [docBusy, setDocBusy] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [mt, setMt] = useState({ title: '', date: '', time: '', minutes: '60', place: '', link: '', agenda: '' });
  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setMsg(null);
    try { await fn(); after?.(); reload(); } catch (e) { setMsg({ tone: 'error', text: e instanceof LocalProblem ? e.message : errorText(e, t) }); }
  };
  if (error) return <Notice tone="error">{errorText(error, t)}</Notice>;
  if (!p) return null;
  const reached = p.milestones.filter(m => m.status === 'reached').length;
  const docs = p.documents ?? [];
  // Website RR-144 (C21-0212): shared documents for people in the room, up to 5 MB each, checked by SHA-256 on download.
  const addDoc = async () => {
    setMsg(null);
    const f = await pickDocument().catch(() => null);
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) { setMsg({ tone: 'error', text: t.docTooBig }); return; }
    setDocBusy('add');
    try { await api(`${base}/documents`, { body: { filename: f.name, base64: f.base64, ...(docTitle.trim() ? { title: docTitle.trim() } : {}) } }); setDocTitle(''); setMsg({ tone: 'ok', text: t.docAdded }); reload(); }
    catch (e) { setMsg({ tone: 'error', text: e instanceof ApiError && e.code === 'file_size' ? t.docTooBig : errorText(e, t) }); }
    finally { setDocBusy(null); }
  };
  const openDoc = async (d: RoomDoc) => {
    setMsg(null); setDocBusy(d.id);
    try {
      const r = await fetch(url(`${base}/documents/${d.id}`), { headers: await authHeaders() });
      if (!r.ok) { const j = await r.json().catch(() => ({})) as { error?: string; message?: string }; throw new ApiError(r.status, j.error ?? 'download_failed', j.message); }
      await saveBytes(d.filename, new Uint8Array(await r.arrayBuffer()), d.contentType);
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
    finally { setDocBusy(null); }
  };
  const summary = p.milestones.length ? t.rmpSummary.replace('{n}', String(reached)).replace('{m}', String(p.milestones.length)) : t.rmpNoMilestones;
  const addMilestone = () => run(async () => {
    if (ms.title.trim().length < 2 || !DATE.test(ms.target)) throw new LocalProblem(t.rmpMsInvalid);
    await api(`${base}/milestones`, { body: { title: ms.title.trim(), targetOn: ms.target } });
  }, () => setMs({ title: '', target: '' }));
  const schedule = () => run(async () => {
    const startsAt = DATE.test(mt.date) && TIME.test(mt.time) ? zonedIso(mt.date, mt.time.padStart(5, '0')) : null;
    const min = Number(mt.minutes);
    if (mt.title.trim().length < 2 || !startsAt || !(min >= 15 && min <= 480)) throw new LocalProblem(t.rmpMtInvalid);
    if (mt.link.trim() && !/^https:\/\//.test(mt.link.trim())) throw new LocalProblem(t.rmpLinkHttps);
    if (mt.place.trim().length < 2 && !mt.link.trim()) throw new LocalProblem(t.rmpPlaceOrLink);
    await api(`${base}/meetings`, { body: { title: mt.title.trim(), startsAt, durationMin: min, place: mt.place.trim() || undefined, videoUrl: mt.link.trim() || undefined, agenda: mt.agenda.trim() || undefined } });
  }, () => setMt({ title: '', date: '', time: '', minutes: '60', place: '', link: '', agenda: '' }));
  const ics = (m: Meeting) => run(async () => {
    const r = await fetch(url(`${base}/meetings/${m.id}/ics`), { headers: await authHeaders() });
    if (!r.ok) throw new ApiError(r.status, 'download_failed', '');
    await saveBytes(`room-meeting-${m.id.slice(0, 8)}.ics`, new Uint8Array(await r.arrayBuffer()), 'text/calendar');
  });
  const tasks = p.tasks ?? []; const people = p.people ?? [];
  const doneN = tasks.filter(x => x.status === 'done').length;
  const taskSummary = tasks.length ? t.rmpTaskSummary.replace('{n}', String(doneN)).replace('{m}', String(tasks.length)) : t.rmpNoTasks;
  const who = (q: { name: string; business: string | null }) => q.business ? `${q.name}, ${q.business}` : q.name;
  const addTask = () => run(async () => {
    if (tk.title.trim().length < 2 || !tk.to || (tk.due && !DATE.test(tk.due))) throw new LocalProblem(t.rmpTaskInvalid);
    await api(`${base}/tasks`, { body: { title: tk.title.trim(), assignedTo: tk.to, ...(tk.due ? { dueOn: tk.due } : {}) } });
  }, () => setTk({ title: '', to: null, due: '' }));
  const answer = (a: string) => tx[`rmpAns_${a}`] ?? a;
  const meeting = (m: Meeting) => <Card key={m.id} testID="room-meeting">
    <P style={{ fontWeight: '700' }}>{m.title}{m.status === 'canceled' ? ` · ${t.rmpCanceled}` : ''}</P>
    <P muted style={{ fontSize: 13 }}>{`${dateTime(m.startsAt, locale)} ${t.rmpCentral} · ${t.rmpMinutes.replace('{n}', String(m.durationMin))}${m.place ? ` · ${m.place}` : ''}`}</P>
    {m.videoUrl ? <P accessibilityRole="link" style={{ fontSize: 13, textDecorationLine: 'underline' }} onPress={() => Linking.openURL(m.videoUrl!)} testID="meeting-link">{t.rmpMeetingLink}</P> : null}
    {m.agenda ? <P style={{ fontSize: 13 }}>{m.agenda}</P> : null}
    <P muted style={{ fontSize: 13 }} testID="meeting-answers">{`${t.rmpScheduledBy} ${m.scheduledBy} · ${t.rmpCounts.replace('{g}', String(m.going)).replace('{n}', String(m.notGoing))}${m.answers.length ? ' · ' + m.answers.map(a => `${a.business ?? a.name}: ${answer(a.answer)}`).join('; ') : ''}`}</P>
    <P style={{ fontSize: 13 }} testID="meeting-my-answer">{`${t.rmpYourAnswer} ${answer(m.myAnswer)}`}</P>
    <Row style={{ gap: 8 }}>
      {m.status === 'scheduled' && !m.past ? <>
        <Button small kind="line" title={t.rmpGoing} onPress={() => run(() => api(`${base}/meetings/${m.id}/answer`, { body: { going: true } }))} testID="meeting-going" />
        <Button small kind="line" title={t.rmpNotGoing} onPress={() => run(() => api(`${base}/meetings/${m.id}/answer`, { body: { going: false } }))} testID="meeting-not-going" />
      </> : null}
      <Button small kind="line" title={t.rmpIcs} onPress={() => ics(m)} testID="meeting-ics" />
      {m.canCancel && !m.past ? <Button small kind="danger" title={t.rmpCancel} onPress={() => run(() => api(`${base}/meetings/${m.id}/cancel`, { body: {} }))} testID="meeting-cancel" /> : null}
    </Row>
  </Card>;
  const upcoming = p.meetings.filter(m => !m.past).reverse(); const earlier = p.meetings.filter(m => m.past);
  return (
    <View>
      {msg ? <Notice tone={msg.tone} testID="plans-msg">{msg.text}</Notice> : null}
      <H2>{t.rmpMilestones}</H2>
      <P testID="milestone-summary">{summary}</P>
      {p.milestones.map(m => <Card key={m.id} testID="room-milestone">
        <P style={{ fontWeight: '700' }}>{`${m.title} · ${tx[`rmpSt_${m.status}`] ?? m.status}`}</P>
        <P muted style={{ fontSize: 13 }}>{`${t.rmpTarget} ${day(m.targetOn, locale)}${m.reachedAt ? ` · ${t.rmpReachedBy.replace('{who}', m.reachedBy ?? '').replace('{d}', day(m.reachedAt, locale))}` : ''}`}</P>
        <Button small kind="line" title={m.reachedAt ? t.rmpReopen : t.rmpMarkReached} onPress={() => run(() => api(`${base}/milestones/${m.id}`, { body: { reached: !m.reachedAt } }))} testID="milestone-toggle" />
      </Card>)}
      <Card testID="milestone-form">
        <P style={{ fontWeight: '700' }}>{t.rmpAddMilestone}</P>
        <Field label={t.rmpMilestone} value={ms.title} onChangeText={v => setMs({ ...ms, title: v })} maxLength={160} testID="milestone-title" />
        <Field label={t.rmpTargetDate} value={ms.target} onChangeText={v => setMs({ ...ms, target: v })} maxLength={10} placeholder="2027-01-31" autoCapitalize="none" testID="milestone-target" />
        <Button title={t.rmpAddMilestone} onPress={addMilestone} testID="milestone-add" />
      </Card>
      <H2>{t.rmpTasks}</H2>
      <P testID="task-summary">{taskSummary}</P>
      {tasks.map(x => <Card key={x.id} testID="room-task" label={x.title}>
        <P style={{ fontWeight: '700' }}>{`${x.title} · ${tx[`rmpTSt_${x.status}`] ?? x.statusLabel}`}</P>
        <P muted style={{ fontSize: 13 }} testID="task-meta">{[`${t.rmpFor} ${x.mine ? t.rmpYou : x.assignedTo.name}`, x.dueOn ? `${t.rmpDue} ${day(x.dueOn, locale)}` : null, `${t.rmpAddedBy} ${x.addedBy}`,
          x.doneAt ? t.rmpDoneBy.replace('{who}', x.doneBy ?? '').replace('{d}', day(x.doneAt, locale)) : null].filter(Boolean).join(' · ')}</P>
        <Row style={{ gap: 8 }}>
          {x.canMark ? <Button small kind="line" title={x.doneAt ? t.rmpTaskReopen : t.rmpTaskDone} onPress={() => run(() => api(`${base}/tasks/${x.id}`, { body: { done: !x.doneAt } }))} testID="task-toggle" /> : null}
          {x.canReassign ? <Button small kind="line" title={t.rmpReassign} onPress={() => setMoving(moving === x.id ? null : x.id)} testID="task-reassign" /> : null}
        </Row>
        {moving === x.id ? <Row style={{ marginTop: 6 }}>{people.map(q => <Chip key={q.id} label={who(q)} active={x.assignedTo.id === q.id}
          onPress={() => run(() => api(`${base}/tasks/${x.id}`, { body: { assignedTo: q.id } }), () => setMoving(null))} testID="task-reassign-to" />)}</Row> : null}
      </Card>)}
      <Card testID="task-form">
        <P style={{ fontWeight: '700' }}>{t.rmpAddTask}</P>
        <Field label={t.rmpTask} value={tk.title} onChangeText={v => setTk({ ...tk, title: v })} maxLength={160} testID="task-title" />
        <Eyebrow>{t.rmpAssignTo}</Eyebrow>
        <Row style={{ marginBottom: 6 }}>{people.map(q => <Chip key={q.id} label={who(q)} active={tk.to === q.id} onPress={() => setTk({ ...tk, to: q.id })} testID="task-assignee" />)}</Row>
        <Field label={t.rmpDueOpt} value={tk.due} onChangeText={v => setTk({ ...tk, due: v })} maxLength={10} placeholder="2027-01-31" autoCapitalize="none" testID="task-due" />
        <P muted style={{ fontSize: 13 }}>{t.rmpTaskNote}</P>
        <Button title={t.rmpAddTask} onPress={addTask} testID="task-add" />
      </Card>
      <H2>{t.rmpMeetings}</H2>
      <P muted style={{ fontSize: 13 }}>{t.rmpMeetingsNote}</P>
      {upcoming.length ? upcoming.map(meeting) : <P muted testID="meetings-none">{t.rmpNoMeetings}</P>}
      {earlier.length ? <><Eyebrow>{t.rmpEarlier}</Eyebrow>{earlier.map(meeting)}</> : null}
      <Card testID="meeting-form">
        <P style={{ fontWeight: '700' }}>{t.rmpSchedule}</P>
        <Field label={t.rmpMeeting} value={mt.title} onChangeText={v => setMt({ ...mt, title: v })} maxLength={160} testID="meeting-title" />
        <Field label={t.rmpDate} value={mt.date} onChangeText={v => setMt({ ...mt, date: v })} maxLength={10} placeholder="2027-01-31" autoCapitalize="none" testID="meeting-date" />
        <Field label={t.rmpTime} value={mt.time} onChangeText={v => setMt({ ...mt, time: v })} maxLength={5} placeholder="14:30" autoCapitalize="none" testID="meeting-time" />
        <Field label={t.rmpMinutesLbl} value={mt.minutes} onChangeText={v => setMt({ ...mt, minutes: v.replace(/\D/g, '') })} maxLength={3} keyboardType="number-pad" testID="meeting-minutes" />
        <Field label={t.rmpPlace} value={mt.place} onChangeText={v => setMt({ ...mt, place: v })} maxLength={300} testID="meeting-place" />
        <Field label={t.rmpLink} value={mt.link} onChangeText={v => setMt({ ...mt, link: v })} maxLength={500} autoCapitalize="none" keyboardType="url" placeholder="https://" testID="meeting-link-input" />
        <Field label={t.rmpAgenda} value={mt.agenda} onChangeText={v => setMt({ ...mt, agenda: v })} maxLength={2000} multiline testID="meeting-agenda" />
        <P muted style={{ fontSize: 13 }}>{t.rmpFormNote}</P>
        <Button title={t.rmpScheduleBtn} onPress={schedule} testID="meeting-add" />
      </Card>
      <H2>{t.rdocTitle}</H2>
      <P muted style={{ fontSize: 13 }} testID="room-docs-count">{t.rdocNote.replace('{n}', String(docs.length)).replace('{m}', String(p.documentLimit ?? 50))}</P>
      {docs.length ? docs.map(d => <Card key={d.id} testID="room-document" label={d.title}>
        <P style={{ fontWeight: '700' }}>{d.title}</P>
        <P muted style={{ fontSize: 13 }} testID="room-document-meta">{`${d.filename} · ${Math.max(1, Math.round(d.sizeBytes / 1024))} ${t.docKb} · ${t.rdocAddedBy.replace('{who}', d.addedBy).replace('{d}', day(d.addedAt, locale))}`}</P>
        <P muted style={{ fontSize: 12 }} testID="room-document-sha">{`SHA-256 ${d.sha256}`}</P>
        <Row>
          <Button small kind="line" title={t.docOpen} busy={docBusy === d.id} onPress={() => openDoc(d)} testID="room-document-open" />
          {d.canRemove ? (removing === d.id ? <>
            <Button small kind="danger" title={t.rdocRemoveYes} onPress={() => run(() => api(`${base}/documents/${d.id}`, { method: 'DELETE' }), () => { setRemoving(null); setMsg({ tone: 'ok', text: t.docRemoved }); })} testID="room-document-remove-yes" />
            <Button small kind="line" title={t.cancel} onPress={() => setRemoving(null)} />
          </> : <Button small kind="line" title={t.docRemove} onPress={() => setRemoving(d.id)} testID="room-document-remove" />) : null}
        </Row>
      </Card>) : <P muted testID="room-docs-none">{t.rdocNone}</P>}
      <Card testID="room-doc-form">
        <P muted style={{ fontSize: 13 }}>{t.rdocRules}</P>
        <Field label={t.docTitleField} value={docTitle} onChangeText={setDocTitle} maxLength={200} testID="room-doc-title" />
        <Button kind="dark" title={t.docChoose} busy={docBusy === 'add'} disabled={docs.length >= (p.documentLimit ?? 50)} onPress={addDoc} testID="room-doc-add" />
      </Card>
      <H2>{t.rmpHistory}</H2>
      {p.history.length ? p.history.map((h, i) => <P key={i} style={{ fontSize: 13 }} testID="room-history-row">{`${h.by} ${tx[`rmpAct_${h.action}`] ?? h.action}: ${h.detail} · ${day(h.at, locale)}`}</P>) : <P muted testID="history-none">{t.rmpNothing}</P>}
    </View>
  );
}
