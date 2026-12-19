import React, { useState } from 'react';
import { View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { P, H2, Card, Field, Button, Notice, Chip, Row, LoadState } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';
import { day } from '../lib/format';

type X = { canManage: boolean; partners: { businessId: string; name: string }[];
  incoming: { id: string; from: string; campaign: string; goal: string | null; startsOn: string | null; endsOn: string | null; status: string; statusLabel: string; link?: string; post?: string }[];
  outgoing: { campaignId: string; campaign: string; partners: { requestId: string; business: string | null; status: string; statusLabel: string; sentAt: string; answeredAt: string | null }[] }[] };

// Website RR-139 (C21-0156, C21-0154): cross-promotion requests between member businesses, on the CRM Social tab, the same as the website.
// Partners answer Accept or Decline; after accepting they get the tagged link and a ready post to share themselves. Nothing is posted.
export function CrossPromotions({ biz }: { biz: string }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const x = useLoad(() => api<X>(`/v1/cross-promotions?businessId=${biz}`), [biz]);
  const [camp, setCamp] = useState<string | null>(null);
  const [goal, setGoal] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const run = async (key: string, fn: () => Promise<string>) => {
    setMsg(null); setBusy(key);
    try { setMsg({ tone: 'ok', text: await fn() }); x.reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(null); }
  };
  const d = x.data;
  const st = (s: string, label: string) => tx[`xpSt_${s}`] ?? label;
  const when = (s: string | null, none: string) => s ? day(s, locale) : none;
  const answer = (id: string, accept: boolean) => run(id + accept, async () => { await api(`/v1/cross-promotions/${id}/answer`, { body: { accept } }); return accept ? t.xpAccepted : t.xpDeclined; });
  const camId = camp ?? d?.outgoing[0]?.campaignId ?? null;
  const send = () => run('send', async () => {
    if (!picked.length) throw new Error();
    const r = await api<{ sent: string[]; skipped: { businessId: string; reason: string }[] }>('/v1/cross-promotions/send', { body: { businessId: biz, campaignId: camId, partnerIds: picked, ...(goal.trim() ? { goal: goal.trim() } : {}) } });
    setPicked([]); setGoal('');
    return t.xpSent.replace('{n}', String(r.sent.length)).replace('{s}', String(r.skipped.length));
  });
  const copy = async (id: string, text: string) => { await Clipboard.setStringAsync(text); setMsg({ tone: 'ok', text: t.xpCopied }); };
  return (
    <View testID="crosspromo">
      <H2>{t.xpIncoming}</H2>
      <P muted style={{ fontSize: 13 }}>{t.xpIncomingNote}</P>
      {msg ? <Notice tone={msg.tone} testID="xp-msg">{msg.text}</Notice> : null}
      <LoadState loading={x.loading} error={x.error} onRetry={x.reload} hasData={!!d} />
      {d ? (d.incoming.length ? d.incoming.map(q => <Card key={q.id} testID="crosspromo-request" label={q.campaign}>
        <P style={{ fontWeight: '700', marginBottom: 0 }}>{`${q.from}: ${q.campaign}`}</P>
        <P style={{ fontSize: 14 }} testID="xp-status">{st(q.status, q.statusLabel)}</P>
        {q.goal ? <P style={{ fontSize: 14 }}>{q.goal}</P> : null}
        {q.startsOn || q.endsOn ? <P muted style={{ fontSize: 13 }}>{t.xpRuns.replace('{a}', when(q.startsOn, t.xpNow)).replace('{b}', when(q.endsOn, t.xpOpenEnd))}</P> : null}
        {q.status === 'requested' && d.canManage ? <Row>
          <Button small title={t.xpAccept} busy={busy === q.id + true} onPress={() => answer(q.id, true)} testID="xp-accept" />
          <Button small kind="line" title={t.xpDecline} busy={busy === q.id + false} onPress={() => answer(q.id, false)} testID="xp-decline" />
        </Row> : null}
        {q.link ? <>
          <P style={{ fontSize: 13 }} testID="xp-link">{q.link}</P>
          <Button small kind="line" title={t.xpCopy} onPress={() => copy(q.id, q.post ?? q.link!)} testID="xp-copy" />
        </> : null}
      </Card>) : <P muted testID="xp-none">{t.xpNone}</P>) : null}
      {d?.canManage ? <Card testID="crosspromo-send">
        <H2>{t.xpSendTitle}</H2>
        {d.outgoing.length ? <>
          <P muted style={{ fontSize: 13 }}>{t.xpCampaign}</P>
          <Row style={{ marginBottom: 8 }}>{d.outgoing.map(c => <Chip key={c.campaignId} label={c.campaign} active={camId === c.campaignId} onPress={() => setCamp(c.campaignId)} testID="xp-campaign" />)}</Row>
          <Field label={t.xpGoal} value={goal} onChangeText={setGoal} maxLength={300} multiline testID="xp-goal" />
          <P muted style={{ fontSize: 13 }}>{t.xpPartners}</P>
          <Row style={{ marginBottom: 8 }}>{d.partners.map(p => <Chip key={p.businessId} label={p.name} active={picked.includes(p.businessId)}
            onPress={() => setPicked(v => v.includes(p.businessId) ? v.filter(i => i !== p.businessId) : [...v, p.businessId])} testID="xp-partner" />)}</Row>
          <P muted style={{ fontSize: 13 }}>{t.xpSendNote}</P>
          <Button title={t.xpSend} busy={busy === 'send'} disabled={!picked.length || !camId} onPress={send} testID="xp-send" />
        </> : <P muted testID="xp-no-campaign">{t.xpNoCampaign}</P>}
        {d.outgoing.filter(c => c.partners.length).map(c => <View key={c.campaignId} testID="crosspromo-campaign" style={{ marginTop: 10 }}>
          <P style={{ fontWeight: '700', marginBottom: 0 }}>{c.campaign}</P>
          {c.partners.map(p => <P key={p.requestId} style={{ fontSize: 13, marginBottom: 0 }} testID="xp-partner-status">{`${p.business ?? ''}: ${st(p.status, p.statusLabel)}`}</P>)}
        </View>)}
      </Card> : null}
    </View>
  );
}
