import React, { useState } from 'react';
import { Text } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, P, H2, Row, LoadState, Card, Button, Field, Notice, Eyebrow } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { longDay, zonedIso } from '../../src/lib/format';
import { DateTimeField } from '../../src/components/datetimefield';
import { BizPicker, type Pick } from '../../src/components/bizpicker';
import { withMember } from '../../src/components/membergate';

type C = { id: string; status: string; purpose: string; role: string; deadline: string; revision: number; myProposal: boolean; outgoing: boolean; partnerId: string; partnerName: string; completedAt?: string | null; outcome?: string | null; completedByMe?: boolean };

/** "December 31, 2027, 5:00 PM Central", the website's deadline line. */
function when(iso: string, locale: 'en' | 'es') {
  const day = new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
  const time = new Date(iso).toLocaleTimeString(locale === 'es' ? 'es-US' : 'en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' });
  return `${longDay(day, locale)}, ${time}`;
}

// Website RR-208 (V30 0044): a member business invites another member business to work with it on something, with the role it
// wants the other business to play and a deadline. The other business accepts, declines or suggests changes; either can end it.
function Collaborations() {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { business } = useSession();
  const biz = business?.id;
  const manager = !!business && ['owner', 'manager'].includes(business.role);
  const params = useLocalSearchParams<{ to?: string; toName?: string }>();
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [who, setWho] = useState<Pick>(params.to && params.toName ? { id: params.to, name: params.toName } : null);
  const [purpose, setPurpose] = useState(''); const [role, setRole] = useState(''); const [date, setDate] = useState(''); const [time, setTime] = useState('');
  const [busy, setBusy] = useState(false);
  const [counter, setCounter] = useState<string | null>(null);
  const [cf, setCf] = useState({ purpose: '', role: '', date: '', time: '' });
  // Website RR-222: an accepted collaboration is marked done, with what came of it.
  const [doneFor, setDoneFor] = useState<string | null>(null); const [outcome, setOutcome] = useState('');
  const { data, error, loading, offline, reload } = useLoad(() => manager ? api<{ connections: C[]; completed?: number }>(`/v1/connections/${biz}`) : Promise.resolve({ connections: [] as C[], completed: 0 }), [biz, manager], `collab-${biz}`);
  if (!manager) return (
    <Screen testID="collaborations" edges={['bottom']}>
      <H2>{t.clbTitle}</H2>
      <Notice testID="clb-no-access">{`${t.clbNoAccessTitle}. ${t.clbNoAccess}`}</Notice>
    </Screen>
  );
  const send = async () => {
    setMsg(null);
    const deadline = zonedIso(date, time);
    if (!who || purpose.trim().length < 3 || !role.trim() || !deadline) { setMsg({ tone: 'error', text: t.clbInvalid }); return; }
    setBusy(true);
    try {
      await api(`/v1/connections/${biz}`, { body: { recipientId: who.id, purpose: purpose.trim(), role: role.trim(), deadline } });
      setMsg({ tone: 'ok', text: t.clbSent }); setWho(null); setPurpose(''); setRole(''); setDate(''); setTime(''); reload();
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  const act = (c: C, action: 'accept' | 'decline' | 'counter' | 'revoke' | 'complete') => async () => {
    setMsg(null);
    let extra = {};
    if (action === 'counter') {
      const deadline = zonedIso(cf.date, cf.time);
      if (cf.purpose.trim().length < 3 || !cf.role.trim() || !deadline) { setMsg({ tone: 'error', text: t.clbInvalid }); return; }
      extra = { purpose: cf.purpose.trim(), role: cf.role.trim(), deadline };
    }
    if (action === 'complete' && outcome.trim()) extra = { outcome: outcome.trim() };
    try {
      await api(`/v1/connections/${biz}/${c.id}`, { body: { revision: c.revision, action, ...extra } });
      setMsg({ tone: 'ok', text: action === 'accept' ? t.clbAccepted : action === 'counter' ? t.clbCountered : action === 'complete' ? t.clbDoneMsg : t.clbSaved });
      setCounter(null); setDoneFor(null); setOutcome(''); reload();
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const message = (c: C) => async () => {
    setMsg(null);
    try { const r = await api<{ id: string }>('/v1/network/message-business', { body: { businessId: c.partnerId } }); router.push({ pathname: '/conversation/[id]', params: { id: r.id, title: c.partnerName } }); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const list = data?.connections;
  const open = (list ?? []).filter(c => ['pending', 'accepted'].includes(c.status));
  const closed = (list ?? []).filter(c => !['pending', 'accepted'].includes(c.status));
  const card = (c: C) => (
    <Card key={c.id} testID="connection">
      <Eyebrow>{tx[`clbSt_${c.status}`] ?? c.status}</Eyebrow>
      <P style={{ fontWeight: '700' }} testID="connection-partner">{c.partnerName}</P>
      <P testID="connection-purpose">{c.purpose}</P>
      <P style={{ fontSize: 13 }} testID="connection-role">{`${c.outgoing ? t.clbRoleOut : t.clbRoleIn}: ${c.role}`}</P>
      <P muted style={{ fontSize: 13 }} testID="connection-deadline">{t.clbDeadlineLine.replace('{d}', when(c.deadline, locale))}</P>
      {c.status === 'pending' && !c.myProposal ? <>
        <Row>
          <Button small title={t.clbAccept} onPress={act(c, 'accept')} testID="connection-accept" />
          <Button small kind="line" title={t.clbDecline} onPress={act(c, 'decline')} testID="connection-decline" />
          <Button small kind="line" title={t.clbSuggest} onPress={() => { setCounter(counter === c.id ? null : c.id); setCf({ purpose: c.purpose, role: c.role, date: '', time: '' }); }} testID="connection-counter" />
        </Row>
        {counter === c.id ? <>
          <Field label={t.clbWork} value={cf.purpose} onChangeText={v => setCf(f => ({ ...f, purpose: v }))} multiline testID="counter-purpose" />
          <Field label={t.clbRole} value={cf.role} onChangeText={v => setCf(f => ({ ...f, role: v }))} testID="counter-role" />
          <DateTimeField mode="date" label={t.clbNewDeadlineDate} value={cf.date} onChange={v => setCf(f => ({ ...f, date: v }))} testID="counter-date" />
          <DateTimeField mode="time" label={t.clbNewDeadlineTime} value={cf.time} onChange={v => setCf(f => ({ ...f, time: v }))} testID="counter-time" />
          <Button small title={t.clbSendChanges} onPress={act(c, 'counter')} testID="counter-send" />
        </> : null}
      </> : null}
      {c.status === 'pending' && c.myProposal ? <P muted style={{ fontSize: 13 }} testID="connection-waiting">{t.clbWaiting.replace('{b}', c.partnerName)}</P> : null}
      {c.status === 'accepted' ? <P style={{ fontSize: 13 }} testID="connection-next">{t.clbNextA}<Text accessibilityRole="link" testID="connection-message" style={{ textDecorationLine: 'underline' }} onPress={message(c)}>{t.clbNextMsg.replace('{b}', c.partnerName)}</Text>{t.clbNextOr}<Text accessibilityRole="link" testID="connection-room" style={{ textDecorationLine: 'underline' }} onPress={() => router.push('/business/rooms')}>{t.clbNextRoom}</Text>{t.clbNextB}</P> : null}
      {c.status === 'completed' && c.completedAt ? <P style={{ fontSize: 13 }} testID="connection-done">{`${(c.completedByMe ? t.clbDoneMe : t.clbDoneThem.replace('{b}', c.partnerName)).replace('{d}', longDay(new Date(c.completedAt).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }), locale))}${c.outcome ? ` ${t.clbDoneWhat.replace('{o}', c.outcome)}` : ''}`}</P> : null}
      {c.status === 'accepted' ? (doneFor === c.id ? <Card testID="connection-complete">
        <Field label={t.clbDoneField} value={outcome} onChangeText={setOutcome} maxLength={1000} testID="connection-outcome" />
        <Button small title={t.clbDoneBtn} onPress={act(c, 'complete')} testID="connection-complete-send" />
      </Card> : <Button small kind="line" title={t.clbDoneOpen} onPress={() => { setDoneFor(c.id); setOutcome(''); }} testID="connection-complete-open" />) : null}
      {/* Website RR-213: Withdraw shows only to the side whose proposal is waiting. */}
      {c.status === 'accepted' || (c.status === 'pending' && c.myProposal) ? <Button small kind="line" title={c.status === 'accepted' ? t.clbEnd : t.clbWithdraw} onPress={act(c, 'revoke')} testID="connection-revoke" /> : null}
    </Card>
  );
  return (
    <Screen testID="collaborations" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <P testID="clb-line">{t.clbLine}</P>
      {data ? <P testID="collab-completed-count">{(data.completed === 1 ? t.clbDone1 : t.clbDoneN).replace('{n}', String(data.completed ?? 0))}</P> : null}
      {msg ? <Notice tone={msg.tone} testID="clb-msg">{msg.text}</Notice> : null}
      <H2>{t.clbOpen}</H2>
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {list && !open.length ? <P muted testID="clb-empty">{t.clbEmpty}</P> : null}
      {open.map(card)}
      {closed.length ? <><H2>{t.clbClosed}</H2>{closed.slice(0, 20).map(card)}</> : null}
      <Card testID="connection-invite">
        <H2>{t.clbInvite}</H2>
        <BizPicker label={t.clbFind} value={who} onChange={setWho} exclude={[biz]} testID="clb-biz" />
        <Field label={t.clbWork} value={purpose} onChangeText={setPurpose} multiline testID="clb-purpose" />
        <Field label={t.clbRoleWant} value={role} onChangeText={setRole} testID="clb-role" />
        <DateTimeField mode="date" label={t.clbDeadlineDate} value={date} onChange={setDate} testID="clb-date" />
        <DateTimeField mode="time" label={t.clbDeadlineTime} value={time} onChange={setTime} testID="clb-time" />
        <Button title={t.clbSend} busy={busy} disabled={busy} onPress={send} testID="clb-send" />
        <P muted style={{ fontSize: 13, marginTop: 8 }} testID="clb-private">{t.clbPrivate}</P>
      </Card>
    </Screen>
  );
}

export default withMember(Collaborations, true);
