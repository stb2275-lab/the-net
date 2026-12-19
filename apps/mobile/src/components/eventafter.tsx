import React, { useState } from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { router } from 'expo-router';
import { Card, H2, P, Row, Chip, Field, Button, Notice, LoadState } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';

type Msg = { tone: 'ok' | 'error'; text: string } | null;
type Ticket = { registrationId: string; number: string; quantity: number; checkedInAt: string | null; code: string; qrSvg: string };

// Website RR-165 (E-19): My ticket. GET /v1/events/:id/my-ticket gives the same code every time, so the phone fetches it rather
// than keeping a one-time token. The host's scanner reads thenet:ticket:<id>:<token>; giving a name at the door still works.
export function MyTicket({ eventId }: { eventId: string }) {
  const { t } = useI18n();
  const { data, error, loading, offline, reload } = useLoad(() => api<{ status: string; ticket: Ticket | null }>(`/v1/events/${eventId}/my-ticket`), [eventId], `ticket-${eventId}`);
  const tk = data?.ticket;
  if (!loading && !error && !tk) return null;
  return (
    <Card testID="my-ticket" style={{ alignItems: 'center' }}>
      <H2>{t.tktTitle}</H2>
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {tk ? <>
        {tk.checkedInAt ? <P testID="ticket-checked-in" style={{ fontWeight: '700' }}>{t.tktCheckedIn}</P> : <P testID="ticket-show">{t.tktShow}</P>}
        <View testID="ticket-qr" accessible accessibilityRole="image" accessibilityLabel={`${t.tktNumber} ${tk.number}`} style={{ width: 240, height: 240, backgroundColor: '#fff' }}>
          <SvgXml xml={tk.qrSvg} width={240} height={240} />
        </View>
        <P testID="ticket-number" style={{ fontSize: 28, letterSpacing: 2, marginTop: 8 }}>{tk.number}</P>
        <P muted style={{ fontSize: 13, textAlign: 'center' }}>{`${t.tktNumber}${tk.quantity > 1 ? ` · ${t.tktAdmits.replace('{n}', String(tk.quantity))}` : ''}. ${t.tktFallback}`}</P>
      </> : null}
    </Card>
  );
}

type Question = { id: string; text: string; type: 'rating' | 'choice' | 'text'; options?: string[] };

// Website RR-165 (E-22): the host's two-question survey, for guests who were checked in, answered once.
export function EventSurvey({ eventId }: { eventId: string }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { data, reload } = useLoad(() => api<{ survey: { questions: Question[]; answered: boolean } | null }>(`/v1/events/${eventId}/survey`).then(r => r.survey).catch(() => null), [eventId], `survey-${eventId}`);
  const [answers, setAnswers] = useState<Record<string, string | number>>({});
  const [msg, setMsg] = useState<Msg>(null); const [busy, setBusy] = useState(false);
  if (!data) return null;
  if (data.answered) return <P muted style={{ fontSize: 13 }} testID="survey-answered">{msg?.tone === 'ok' ? msg.text : t.srvAnswered}</P>;
  const required = data.questions.filter(q => q.type !== 'text');
  const ready = required.every(q => answers[q.id] !== undefined && answers[q.id] !== '');
  const send = async () => {
    setBusy(true); setMsg(null);
    try {
      const body: Record<string, string | number> = {};
      for (const q of data.questions) { const v = answers[q.id]; if (v !== undefined && String(v).trim() !== '') body[q.id] = typeof v === 'string' ? v.trim() : v; }
      await api(`/v1/events/${eventId}/survey/responses`, { body: { answers: body } });
      setMsg({ tone: 'ok', text: t.srvThanks }); reload();
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  const label = (q: Question) => tx[`srvQ_${q.id}`] ?? q.text;
  return (
    <Card testID="event-survey">
      <H2>{t.srvTitle}</H2>
      <P muted style={{ fontSize: 13 }}>{t.srvNote}</P>
      {data.questions.map(q => <View key={q.id} style={{ marginBottom: 8 }} testID={`survey-q-${q.id}`}>
        <P style={{ fontSize: 14 }}>{q.type === 'text' ? `${label(q)} ${t.srvOptional}` : label(q)}</P>
        {q.type === 'rating' ? <Row>{[5, 4, 3, 2, 1].map(n => <Chip key={n} label={n === 5 ? t.srvVery : n === 1 ? t.srvNot : String(n)} active={answers[q.id] === n} onPress={() => setAnswers(a => ({ ...a, [q.id]: n }))} testID={`survey-${q.id}-${n}`} />)}</Row>
          : q.type === 'choice' ? <Row>{(q.options ?? []).map(o => <Chip key={o} label={tx[`srvOpt_${o}`] ?? o} active={answers[q.id] === o} onPress={() => setAnswers(a => ({ ...a, [q.id]: o }))} testID={`survey-${q.id}-${o}`} />)}</Row>
          : <Field label={label(q)} value={String(answers[q.id] ?? '')} onChangeText={v => setAnswers(a => ({ ...a, [q.id]: v }))} multiline maxLength={2000} testID={`survey-${q.id}`} />}
      </View>)}
      {msg ? <Notice tone={msg.tone} testID="survey-msg">{msg.text}</Notice> : null}
      <Button title={t.srvSend} disabled={!ready} busy={busy} onPress={send} testID="survey-send" />
    </Card>
  );
}

type After = { ended: boolean; came: number; agreedToFollowUp: number; thanks: { count: number; message: string } | null; survey: { count: number } | null;
  results: { responses: number; averageRating: number | null; wouldComeAgain: number; wouldNotComeAgain: number; comments: string[] } };

// Website RR-165 (E-22): once the event has ended, the host thanks the guests who came, sends the survey once, and follows up.
export function AfterEvent({ eventId }: { eventId: string }) {
  const { t } = useI18n();
  const { data, reload } = useLoad(() => api<After>(`/v1/events/${eventId}/after`).catch(() => null), [eventId], `after-${eventId}`);
  const [note, setNote] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null); const [busy, setBusy] = useState<string | null>(null);
  if (!data || !data.ended) return null;
  const text = note ?? t.aftDefaultNote;
  const run = (key: string, f: () => Promise<string>) => async () => {
    setBusy(key); setMsg(null);
    try { setMsg({ tone: 'ok', text: await f() }); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(null); }
  };
  const r = data.results;
  return (
    <Card testID="after-event">
      <H2>{t.aftTitle}</H2>
      <P muted style={{ fontSize: 13 }} testID="after-intro">{t.aftIntro.replace('{n}', String(data.came))}</P>
      {msg ? <Notice tone={msg.tone} testID="after-msg">{msg.text}</Notice> : null}
      <View testID="after-thanks" style={{ marginTop: 8 }}>
        <P style={{ fontWeight: '700' }}>{`${t.aftThanksH}${data.thanks ? ` · ${t.aftSentTo.replace('{n}', String(data.thanks.count))}` : ''}`}</P>
        <P muted style={{ fontSize: 13 }}>{t.aftThanksNote}</P>
        {data.thanks ? <P style={{ fontSize: 14 }} testID="after-thanks-text">{data.thanks.message}</P> : data.came ? <>
          <Field label={t.aftYourNote} value={text} onChangeText={setNote} multiline maxLength={600} testID="after-thanks-note" />
          <Button title={t.aftSendThanks} busy={busy === 'thanks'} disabled={text.trim().length < 3} testID="after-thanks-send"
            onPress={run('thanks', async () => t.aftThanksSent.replace('{n}', String((await api<{ sent: number }>(`/v1/events/${eventId}/after/thank-you`, { body: { message: text.trim() } })).sent)))} />
        </> : <P muted style={{ fontSize: 13 }} testID="after-nobody">{t.aftNobody}</P>}
      </View>
      <View testID="after-survey" style={{ marginTop: 12 }}>
        <P style={{ fontWeight: '700' }}>{`${t.aftSurveyH}${data.survey ? ` · ${t.aftSentTo.replace('{n}', String(data.survey.count))}` : ''}`}</P>
        <P muted style={{ fontSize: 13 }}>{t.aftSurveyNote}</P>
        {data.survey ? <P style={{ fontSize: 14 }} testID="survey-results">{[`${r.responses} ${t.aftAnswered}`, ...(r.averageRating != null ? [t.aftAverage.replace('{n}', String(r.averageRating))] : []),
          `${r.wouldComeAgain} ${t.aftAgain}`, `${r.wouldNotComeAgain} ${t.aftNotAgain}`].join(' · ')}</P>
          : data.came ? <Button kind="line" title={t.aftSendSurvey} busy={busy === 'survey'} testID="after-survey-send"
            onPress={run('survey', async () => t.aftSurveySent.replace('{n}', String((await api<{ sent: number }>(`/v1/events/${eventId}/after/survey`, { body: {} })).sent)))} /> : null}
        {data.survey && r.comments.length ? r.comments.map((c, i) => <P key={i} style={{ fontSize: 13 }} testID="survey-comment">{`“${c}”`}</P>) : null}
      </View>
      <View style={{ marginTop: 12 }}>
        <P style={{ fontWeight: '700' }}>{t.aftFollowH}</P>
        <P muted style={{ fontSize: 13 }} testID="after-agreed">{t.aftFollowNote.replace('{n}', String(data.agreedToFollowUp))}</P>
        {data.agreedToFollowUp ? <Button small kind="line" title={t.aftOpenCrm} onPress={() => router.push('/business/crm')} testID="after-open-crm" /> : null}
      </View>
    </Card>
  );
}
