import React, { useState } from 'react';
import { Linking } from 'react-native';
import { router } from 'expo-router';
import { P, H2, Chip, Row, Card, Button, Notice } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';
import { day, dateTime } from '../lib/format';
import { teacherLine, type Teacher } from '../lib/academy';

// Website RR-179 on one course: who teaches it (the website's Teacher panel: business, bio, website, credentials the office checked,
// disclosure, the education-only line) and, for the course's editors, the Live class link to a workshop or training session from Events.

export function TeacherPanel({ teacher, fallback }: { teacher: Teacher | null; fallback: string }) {
  const { t, locale } = useI18n();
  if (!teacher) return null;
  const biz = teacher.business;
  return (
    <Card testID="course-teacher-panel">
      <H2>{teacherLine(t, teacher, fallback)}</H2>
      {biz ? (biz.slug ? <Button small kind="line" title={biz.name} onPress={() => router.push(`/m/${biz.slug}`)} testID="teacher-business" /> : <P style={{ fontSize: 14 }} testID="teacher-business">{biz.name}</P>) : null}
      {teacher.bio ? <P style={{ fontSize: 14 }}>{teacher.bio}</P> : null}
      {teacher.website ? <Button small kind="line" title={teacher.website} onPress={() => Linking.openURL(teacher.website!)} testID="teacher-website" /> : null}
      {teacher.credentials?.length ? teacher.credentials.map((c, i) => <P key={i} style={{ fontSize: 13 }} testID="teacher-credential">
        {`${c.label}${c.issuer ? `, ${c.issuer}` : ''} · ${t.crCheckedBy.replace('{d}', day(c.checkedAt, locale))}`}</P>) : null}
      {teacher.disclosure ? <P style={{ fontSize: 13 }} testID="teacher-disclosure">{`${t.crDisclosure} ${teacher.disclosure}`}</P> : null}
      <P muted style={{ fontSize: 13 }}>{t.crEduOnly}</P>
    </Card>
  );
}

type Ev = { id: string; title: string; startsAt: string; status: string };

export function LiveClassForm({ courseId, current, onSaved }: { courseId: string; current: string | null; onSaved: () => void }) {
  const { t, locale } = useI18n();
  const [pick, setPick] = useState<string | null>(current);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const ev = useLoad(() => api<{ events: Ev[] }>(`/v1/events?from=${encodeURIComponent(new Date().toISOString())}&limit=100`), [], 'course-live-events');
  const opts = (ev.data?.events ?? []).filter(e => e.status !== 'canceled');
  const save = async () => {
    setMsg(null);
    try { await api(`/v1/classroom/courses/${courseId}/live`, { body: { eventId: pick } }); setMsg({ tone: 'ok', text: t.crLiveSaved }); onSaved(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  return (
    <Card testID="course-live-form">
      <H2>{t.crLiveTitle}</H2>
      <P muted style={{ fontSize: 13 }}>{t.crLiveNote}</P>
      {msg ? <Notice tone={msg.tone} testID="course-live-msg">{msg.text}</Notice> : null}
      {ev.data && !opts.length ? <P muted style={{ fontSize: 13 }} testID="course-live-none">{t.crLiveNone}</P> : null}
      {opts.length ? <>
        <P muted style={{ fontSize: 13 }}>{t.crLiveEvent}</P>
        <Row style={{ marginBottom: 8 }}>{opts.map(e => <Chip key={e.id} label={`${e.title}, ${dateTime(e.startsAt, locale)}`} active={pick === e.id} onPress={() => setPick(e.id)} testID="course-live-event" />)}</Row>
        <Button small kind="line" title={t.crLiveBtn} disabled={!pick} onPress={save} testID="course-live-save" />
      </> : null}
    </Card>
  );
}
