import React, { useState } from 'react';
import { View } from 'react-native';
import { P, H2, Card, Button, Field, Notice, Chip, Row } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';
import { day } from '../lib/format';
import type { Strings } from '../lib/strings';

// Website RR-192: the member and sponsor sides of the sponsor relationship, the same records and wording as SponsorRelations.tsx on /portal/sponsors.
// A member says yes or no to sponsor introductions and answers each one the office proposes. A sponsor sees its sponsor manager, the twice-a-year
// feedback form when this half's is open, and the introductions members accepted. The office side (manager, touchpoints, proposing) stays on the website.
type Intro = { id: string; sponsor: string; member: string; purpose: string; status: string; createdAt: string; answeredAt: string | null; declineNote: string | null };
type Prefs = { open: boolean; canChange: boolean; introductions: Intro[] };
type Mine = { manager: string | null; active: boolean; period: string; feedbackDue: boolean; canAnswer: boolean; feedback: { period: string; goalsMet: string }[]; introductions: Intro[] };

export const halfLabel = (t: Strings, p: string) => { const [y, h] = p.split('-H'); return (h === '1' ? t.spsH1 : t.spsH2).replace('{y}', y ?? ''); };
type Msg = { tone: 'ok' | 'error'; text: string } | null;

export function MemberIntros({ businessId }: { businessId: string }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { data, reload } = useLoad(() => api<Prefs>(`/v1/spotlight/sponsors/intro-prefs?businessId=${businessId}`), [businessId], 'sp-intros-' + businessId);
  const [busy, setBusy] = useState<string | null>(null); const [msg, setMsg] = useState<Msg>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  if (!data) return null;
  const run = async (key: string, fn: () => Promise<unknown>) => {
    setMsg(null); setBusy(key);
    try { await fn(); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(null); }
  };
  return (
    <Card testID="sp-intros">
      <H2>{t.spiTitle}</H2>
      <P style={{ fontSize: 14 }}>{t.spiBody}</P>
      <P style={{ fontWeight: '700' }} testID="sp-intros-status">{data.open ? t.spiOpen : t.spiClosed}</P>
      {msg ? <Notice tone={msg.tone} testID="sp-intros-msg">{msg.text}</Notice> : null}
      {data.canChange ? <Button kind="line" title={data.open ? t.spiStop : t.spiYes} busy={busy === 'prefs'} testID="sp-intros-toggle"
        onPress={() => run('prefs', () => api('/v1/spotlight/sponsors/intro-prefs', { method: 'PUT', body: { businessId, open: !data.open } }))} /> : null}
      {data.introductions.map(i => <View key={i.id} testID="sp-intro-for-you" style={{ marginTop: 10 }}>
        <P style={{ fontWeight: '700' }}>{i.sponsor}</P>
        <P style={{ fontSize: 14 }}>{i.purpose}</P>
        {i.declineNote ? <P muted style={{ fontSize: 13 }}>{t.spiYourNote.replace('{note}', i.declineNote)}</P> : null}
        {i.status === 'proposed' && data.canChange ? <>
          <Button title={t.accept} busy={busy === 'a' + i.id} testID="sp-intro-accept"
            onPress={() => run('a' + i.id, () => api(`/v1/spotlight/sponsors/introductions/${i.id}/answer`, { body: { decision: 'accept' } }))} />
          <Field label={t.spiNote} value={notes[i.id] ?? ''} onChangeText={v => setNotes({ ...notes, [i.id]: v })} maxLength={500} testID="sp-intro-note" />
          <Button kind="line" title={t.decline} busy={busy === 'd' + i.id} testID="sp-intro-decline"
            onPress={() => run('d' + i.id, () => api(`/v1/spotlight/sponsors/introductions/${i.id}/answer`, { body: { decision: 'decline', ...(notes[i.id]?.trim() ? { note: notes[i.id]!.trim() } : {}) } }))} />
        </> : <P style={{ fontSize: 13, fontWeight: '700' }} testID="sp-intro-state">{tx[`spiSt_${i.status}`] ?? i.status}</P>}
      </View>)}
    </Card>
  );
}

export function SponsorSide({ businessId }: { businessId: string }) {
  const { t, locale } = useI18n();
  const { data, reload } = useLoad(() => api<Mine>(`/v1/spotlight/sponsors/my-relationship?businessId=${businessId}`), [businessId], 'sp-mine-' + businessId);
  const [goals, setGoals] = useState<'yes' | 'partly' | 'no' | null>(null);
  const [most, setMost] = useState(''); const [change, setChange] = useState('');
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<Msg>(null);
  if (!data) return null;
  if (!data.active && !data.manager && !data.introductions.length) return null;
  const send = async () => {
    setMsg(null); setBusy(true);
    try {
      await api('/v1/spotlight/sponsors/feedback', { body: { businessId, goalsMet: goals, ...(most.trim() ? { mostValue: most.trim() } : {}), ...(change.trim() ? { change: change.trim() } : {}) } });
      setMsg({ tone: 'ok', text: t.spsThanks }); setGoals(null); setMost(''); setChange(''); reload();
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  return (
    <Card testID="sp-mine">
      <H2>{t.spsTitle}</H2>
      <P testID="sp-mine-manager">{data.manager ? t.spsManager.replace('{name}', data.manager) : t.spsNoManager}</P>
      {msg ? <Notice tone={msg.tone} testID="sp-mine-msg">{msg.text}</Notice> : null}
      {data.feedbackDue && data.canAnswer ? <View testID="sp-feedback">
        <P style={{ fontWeight: '700' }}>{t.spsHow.replace('{period}', halfLabel(t, data.period))}</P>
        <P style={{ fontSize: 13, marginBottom: 4 }}>{t.spsGoals}</P>
        <Row style={{ marginBottom: 8 }}>{([['yes', t.spsYes], ['partly', t.spsPartly], ['no', t.spsNo]] as const).map(([k, l]) =>
          <Chip key={k} label={l} active={goals === k} onPress={() => setGoals(k)} testID={`sp-goals-${k}`} />)}</Row>
        <Field label={t.spsMost} value={most} onChangeText={setMost} maxLength={2000} multiline testID="sp-most" />
        <Field label={t.spsChange} value={change} onChangeText={setChange} maxLength={2000} multiline testID="sp-change" />
        <Button title={t.spsSend} busy={busy} disabled={!goals} onPress={send} testID="sp-feedback-send" />
      </View> : data.feedback.length ? <P muted style={{ fontSize: 13 }} testID="sp-feedback-done">{t.spsDone.replace('{period}', halfLabel(t, data.feedback[0]!.period))}</P> : null}
      <P style={{ fontWeight: '700', marginTop: 8 }}>{t.spsIntros}</P>
      {data.introductions.length ? data.introductions.map(i => <View key={i.id} testID="sp-mine-intro" style={{ marginBottom: 6 }}>
        <P style={{ fontSize: 14 }}>{`${i.member} · ${i.purpose}`}</P>
        {i.answeredAt ? <P muted style={{ fontSize: 13 }}>{day(i.answeredAt.slice(0, 10), locale)}</P> : null}
      </View>) : <P muted style={{ fontSize: 13 }} testID="sp-mine-none">{t.spsNone}</P>}
    </Card>
  );
}
