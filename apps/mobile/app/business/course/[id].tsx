import React, { useState } from 'react';
import { Linking } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Screen, P, H1, H2, Chip, Row, LoadState, Card, Button, Field, Notice, Eyebrow } from '../../../src/components/ui';
import { SaveButton } from '../../../src/components/save';
import { api } from '../../../src/lib/api';
import { useLoad } from '../../../src/lib/useLoad';
import { useI18n } from '../../../src/lib/i18n';
import { errorText } from '../../../src/lib/errors';
import { day, dateTime } from '../../../src/lib/format';

type Lesson = { id: string; title: string; kind: string; completed: boolean; quizScore: number | null; releaseAt: string | null; open: boolean; body: string | null; mediaUrl: string | null; questions: { id: string; prompt: string; options: string[] }[] };
type Detail = { course: { id: string; title: string; summary: string; category: string; instructor: string; minLevel: number; status: string; editor: boolean; locked: boolean };
  modules: { id: string; title: string; lessons: Lesson[] }[]; certificate: { number: string; issuedAt: string } | null };
const KINDS = ['text', 'video', 'document', 'audio'] as const;

// One Classroom course (GET /v1/classroom/courses/:id): lessons open by level and release date, quizzes are scored on the server,
// and the course's instructor adds modules and lessons and sends a draft for approval, as on the website.
export default function CourseScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [answers, setAnswers] = useState<Record<string, Record<string, number>>>({});
  const [mod, setMod] = useState('');
  const [nl, setNl] = useState<Record<string, { title: string; kind: string; body: string; mediaUrl: string }>>({});
  const { data, error, loading, offline, reload } = useLoad(() => api<Detail>(`/v1/classroom/courses/${id}`), [id], `course-${id}`);
  const run = (f: () => Promise<unknown>) => async () => { setMsg(null); try { await f(); setMsg({ tone: 'ok', text: t.crSaved }); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } };
  const complete = (l: Lesson) => async () => {
    setMsg(null);
    try {
      const r = await api<{ completed: boolean; score: number | null; pass?: number; certificate?: string | null }>(`/v1/classroom/lessons/${l.id}/complete`, { body: { answers: answers[l.id] ?? {} } });
      if (!r.completed) setMsg({ tone: 'error', text: t.crQuizFailed.replace('{score}', String(r.score)).replace('{pass}', String(r.pass)) });
      else setMsg({ tone: 'ok', text: r.certificate ? t.crCertEarned.replace('{no}', r.certificate) : t.crCompleted });
      reload();
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const c = data?.course;
  const draft = (m: string) => nl[m] ?? { title: '', kind: 'text', body: '', mediaUrl: '' };
  return (
    <Screen testID="course" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Stack.Screen options={{ title: c?.title ?? t.crTitle }} />
      {msg ? <Notice tone={msg.tone} testID="course-msg">{msg.text}</Notice> : null}
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {c ? <>
        <Eyebrow>{`${tx[`crCat_${c.category}`] ?? c.category} · ${tx[`crSt_${c.status}`] ?? c.status}`}</Eyebrow>
        <H1>{c.title}</H1>
        <P muted>{c.instructor}</P>
        <P>{c.summary}</P>
        {c.status === 'published' ? <Row><SaveButton kind="course" refId={c.id} testID="course-save" onError={text => setMsg({ tone: 'error', text })} /></Row> : null}
        {c.locked ? <Notice tone="error" testID="course-locked">{`${t.crLockedMsg} ${c.minLevel}.`}</Notice> : null}
        {data!.certificate ? <Notice tone="ok" testID="course-cert">{`${t.crCert} ${data!.certificate.number} ${t.crIssued} ${day(data!.certificate.issuedAt, locale)}. ${t.crCertCheck}`}</Notice> : null}
        {c.editor && c.status === 'draft' ? <Button kind="line" title={t.crSendApproval} onPress={run(() => api(`/v1/classroom/courses/${c.id}/status`, { body: { status: 'pending' } }))} testID="course-send-approval" /> : null}
        {data!.modules.map(m => <Card key={m.id} testID="module">
          <H2>{m.title}</H2>
          {m.lessons.map(l => <Card key={l.id} testID="lesson">
            <Eyebrow>{`${tx[`crKind_${l.kind}`] ?? l.kind}${l.completed ? ` · ${t.crDone}${l.quizScore != null ? ` ${l.quizScore}%` : ''}` : ''}`}</Eyebrow>
            <P style={{ fontWeight: '700' }}>{l.title}</P>
            {!l.open ? <P muted style={{ fontSize: 13 }} testID="lesson-closed">{l.releaseAt ? `${t.crOpens} ${dateTime(l.releaseAt, locale)}` : t.crLockedLesson}</P> : null}
            {l.body ? <P style={{ fontSize: 14 }}>{l.body}</P> : null}
            {l.mediaUrl ? <Button small kind="line" title={`${t.crOpenMedia} ${(tx[`crKind_${l.kind}`] ?? l.kind).toLowerCase()}`} onPress={() => Linking.openURL(l.mediaUrl!)} testID="lesson-media" /> : null}
            {l.open && !l.completed && c.status === 'published' ? <>
              {l.questions.map(q => <React.Fragment key={q.id}>
                <P style={{ fontSize: 14, fontWeight: '700' }}>{q.prompt}</P>
                <Row style={{ marginBottom: 6 }}>{q.options.map((o, i) => <Chip key={i} label={o} active={answers[l.id]?.[q.id] === i} onPress={() => setAnswers({ ...answers, [l.id]: { ...(answers[l.id] ?? {}), [q.id]: i } })} testID="quiz-option" />)}</Row>
              </React.Fragment>)}
              <Button small kind="line" title={l.questions.length ? t.crSubmitAnswers : t.crMarkComplete} disabled={l.questions.some(q => answers[l.id]?.[q.id] == null)} onPress={complete(l)} testID="lesson-complete" />
            </> : null}
          </Card>)}
          {c.editor ? <Card testID="lesson-form">
            <H2>{t.crAddLesson}</H2>
            <Field label={t.crTitleField} value={draft(m.id).title} onChangeText={v => setNl({ ...nl, [m.id]: { ...draft(m.id), title: v } })} maxLength={160} testID="lesson-title" />
            <Row style={{ marginBottom: 8 }}>{KINDS.map(k => <Chip key={k} label={tx[`crKind_${k}`]!} active={draft(m.id).kind === k} onPress={() => setNl({ ...nl, [m.id]: { ...draft(m.id), kind: k } })} testID={`lesson-kind-${k}`} />)}</Row>
            <Field label={t.crLessonText} value={draft(m.id).body} onChangeText={v => setNl({ ...nl, [m.id]: { ...draft(m.id), body: v } })} multiline maxLength={20000} testID="lesson-body" />
            <Field label={t.crMediaLink} value={draft(m.id).mediaUrl} onChangeText={v => setNl({ ...nl, [m.id]: { ...draft(m.id), mediaUrl: v } })} autoCapitalize="none" keyboardType="url" maxLength={500} testID="lesson-media-url" />
            <Button small kind="line" title={t.crAddLessonBtn} disabled={draft(m.id).title.trim().length < 2 || (draft(m.id).kind !== 'text' && !draft(m.id).mediaUrl.trim().startsWith('https://')) || (!!draft(m.id).mediaUrl.trim() && !draft(m.id).mediaUrl.trim().startsWith('https://'))}
              onPress={run(async () => { const d = draft(m.id); await api(`/v1/classroom/modules/${m.id}/lessons`, { body: { title: d.title.trim(), kind: d.kind, ...(d.body.trim() ? { body: d.body.trim() } : {}), ...(d.mediaUrl.trim() ? { mediaUrl: d.mediaUrl.trim() } : {}) } }); setNl({ ...nl, [m.id]: { title: '', kind: 'text', body: '', mediaUrl: '' } }); })} testID="lesson-add" />
          </Card> : null}
        </Card>)}
        {c.editor ? <Card testID="module-form">
          <H2>{t.crAddModule}</H2>
          <Field label={t.crModuleTitle} value={mod} onChangeText={setMod} maxLength={160} testID="module-title" />
          <Button small kind="line" title={t.crAddModuleBtn} disabled={mod.trim().length < 2} onPress={run(async () => { await api(`/v1/classroom/courses/${c.id}/modules`, { body: { title: mod.trim() } }); setMod(''); })} testID="module-add" />
        </Card> : null}
      </> : null}
    </Screen>
  );
}
