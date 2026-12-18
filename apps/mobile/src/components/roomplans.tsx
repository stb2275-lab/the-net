import React, { useState } from 'react';
import { Linking, View } from 'react-native';
import { Card, H2, P, Field, Button, Row, Notice, Eyebrow } from './ui';
import { api, authHeaders, url, ApiError } from '../lib/api';
import { errorText } from '../lib/errors';
import { saveBytes } from '../lib/files';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { dateTime, day, zonedIso } from '../lib/format';

type Meeting = { id: string; title: string; startsAt: string; durationMin: number; place: string | null; videoUrl: string | null; agenda: string | null; status: string; past: boolean;
  scheduledBy: string; myAnswer: string; going: number; notGoing: number; answers: { name: string; business: string | null; answer: string }[]; canCancel: boolean };
type Plans = { milestones: { id: string; title: string; targetOn: string; status: string; reachedBy: string | null; reachedAt: string | null }[];
  meetings: Meeting[]; history: { by: string; action: string; detail: string; at: string }[] };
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
  const [mt, setMt] = useState({ title: '', date: '', time: '', minutes: '60', place: '', link: '', agenda: '' });
  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setMsg(null);
    try { await fn(); after?.(); reload(); } catch (e) { setMsg({ tone: 'error', text: e instanceof LocalProblem ? e.message : errorText(e, t) }); }
  };
  if (error) return <Notice tone="error">{errorText(error, t)}</Notice>;
  if (!p) return null;
  const reached = p.milestones.filter(m => m.status === 'reached').length;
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
      <H2>{t.rmpHistory}</H2>
      {p.history.length ? p.history.map((h, i) => <P key={i} style={{ fontSize: 13 }} testID="room-history-row">{`${h.by} ${tx[`rmpAct_${h.action}`] ?? h.action}: ${h.detail} · ${day(h.at, locale)}`}</P>) : <P muted testID="history-none">{t.rmpNothing}</P>}
    </View>
  );
}
