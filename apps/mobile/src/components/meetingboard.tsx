import React, { useState } from 'react';
import { router } from 'expo-router';
import { P, H2, Card, Button, Field, Notice, Chip, Row } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';

// Website RR-206 (V30 0061 port): one private meeting board per event for the host's team, and a way for registered guests to send the
// host an offer, a need or an idea. Guests never see the board itself or anyone else's notes.
type Info = { host: boolean; boardId: string | null; archived: boolean; canContribute: boolean };
const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.floor(Math.random() * 16); return (c === 'x' ? r : (r & 3) | 8).toString(16); });

export function MeetingBoardPanel({ eventId, status }: { eventId: string; status: string }) {
  const { t } = useI18n();
  const { data, reload } = useLoad(() => api<Info>(`/v1/ecosystem/whiteboards/event/${eventId}`).catch(() => null), [eventId]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!data?.host) return null;
  const start = async () => {
    setBusy(true); setErr(null);
    try { const r = await api<{ id: string }>(`/v1/ecosystem/whiteboards/event/${eventId}`, { body: {} }); reload(); router.push(`/business/whiteboard?id=${r.id}`); }
    catch (e) { setErr(errorText(e, t)); } finally { setBusy(false); }
  };
  return (
    <Card testID="meeting-board">
      <H2>{t.mtbTitle}</H2>
      <P muted style={{ fontSize: 13 }}>{t.mtbNote}</P>
      {err ? <Notice tone="error">{err}</Notice> : null}
      {data.boardId ? <Button small kind="line" title={t.mtbOpen} onPress={() => router.push(`/business/whiteboard?id=${data.boardId}`)} testID="meeting-board-open" />
        : ['canceled', 'suspended'].includes(status) ? <P muted style={{ fontSize: 13 }} testID="meeting-board-closed">{t.mtbClosed}</P>
        : <Button small kind="line" title={t.mtbStart} busy={busy} onPress={start} testID="meeting-board-start" />}
    </Card>
  );
}

export function MeetingContribute({ eventId }: { eventId: string }) {
  const { t } = useI18n();
  const { data } = useLoad(() => api<Info>(`/v1/ecosystem/whiteboards/event/${eventId}`).catch(() => null), [eventId]);
  const [lane, setLane] = useState<string | null>(null);
  const [body, setBody] = useState('');
  const [share, setShare] = useState(false);
  const [key, setKey] = useState(uuid);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  if (!data?.canContribute) return null;
  const send = async () => {
    setBusy(true); setMsg(null);
    try {
      await api(`/v1/ecosystem/whiteboards/event/${eventId}/contribute`, { body: { lane, body: body.trim(), clientKey: key, shareWithOrganizer: true } });
      setBody(''); setLane(null); setShare(false); setKey(uuid()); setMsg({ tone: 'ok', text: t.mtbSent });
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  const kinds: [string, string][] = [['offers', t.mtbOffer], ['needs', t.mtbNeed], ['ideas', t.mtbIdea]];
  return (
    <Card testID="meeting-contribute">
      <H2>{t.mtbSendTitle}</H2>
      <P muted style={{ fontSize: 13 }}>{t.mtbSendNote}</P>
      <P style={{ fontSize: 13, fontWeight: '700' }}>{t.mtbKind}</P>
      <Row>{kinds.map(([k, l]) => <Chip key={k} label={l} active={lane === k} onPress={() => setLane(k)} testID={`mc-kind-${k}`} />)}</Row>
      <Field label={t.mtbYourNote} value={body} onChangeText={setBody} multiline maxLength={1000} testID="mc-body" />
      <P testID="mc-share" accessibilityRole="checkbox" accessibilityState={{ checked: share }} aria-checked={share} onPress={() => setShare(s => !s)} style={{ fontSize: 14 }}>{share ? '☑' : '☐'} {t.mtbShare}</P>
      {msg ? <Notice tone={msg.tone} testID="mc-result">{msg.text}</Notice> : null}
      <Button small title={t.mtbSend} busy={busy} disabled={!lane || !body.trim() || !share} onPress={send} testID="mc-send" />
    </Card>
  );
}
