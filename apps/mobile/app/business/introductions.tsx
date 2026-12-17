import React, { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, P, H2, Chip, Row, LoadState, Card, Button, Field, Notice, ListItem, Eyebrow } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { day } from '../../src/lib/format';
import type { Business } from '../../src/lib/types';

type Party = { businessId: string; name: string; slug?: string | null };
type Intro = { id: string; status: string; reason: string; connectorNote: string | null; targetNote: string | null; createdAt: string; requester: Party; target: Party; connector: Party | null };
type Lists = { sent: Intro[]; toIntroduce: Intro[]; received: Intro[]; staffQueue: Intro[] | null };
type Match = { businessId: string; name: string; slug: string; city: string | null; industry: string | null; why: string };
type Tab = 'matches' | 'ask' | 'mine' | 'make';
type Pick = { id: string; name: string } | null;

// Introductions, the same records as the website's /portal/introductions (GET /v1/ecosystem/matches, GET and POST /v1/ecosystem/intros, POST /intros/:id).
export default function Introductions() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const tx = t as unknown as Record<string, string>;
  const p = useLocalSearchParams<{ tab?: string; to?: string; toName?: string }>();
  const biz = business?.id;
  const [tab, setTab] = useState<Tab>(p.to ? 'ask' : (['matches', 'ask', 'mine', 'make'] as string[]).includes(p.tab ?? '') ? (p.tab as Tab) : 'matches');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [target, setTarget] = useState<Pick>(p.to && p.toName ? { id: p.to, name: p.toName } : null);
  const [connector, setConnector] = useState<Pick>(null);
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const { data, error, loading, offline, reload } = useLoad(async () => {
    if (tab === 'matches') return { matches: (await api<{ matches: Match[] }>(`/v1/ecosystem/matches?businessId=${biz}`)).matches };
    if (tab === 'ask') return {};
    return { lists: await api<Lists>(`/v1/ecosystem/intros?businessId=${biz}`) };
  }, [biz, tab], `intros-${biz}-${tab}`);
  if (!biz) return <Screen testID="introductions" edges={['bottom']}><Notice>{t.noBusiness}</Notice></Screen>;
  const why = (w: string) => (w.startsWith('Same industry and') ? t.inWhy_ic : w.startsWith('Same industry') ? t.inWhy_i : t.inWhy_c);
  const act = (i: Intro, action: string) => async () => {
    setMsg(null);
    try { await api(`/v1/ecosystem/intros/${i.id}`, { body: { action, ...(notes[i.id]?.trim() ? { note: notes[i.id]!.trim() } : {}) } }); setNotes(n => ({ ...n, [i.id]: '' })); setMsg({ tone: 'ok', text: t.inDone }); reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const message = (to: Party) => async () => {
    setMsg(null);
    try { const c = await api<{ id: string }>('/v1/network/message-business', { body: { businessId: to.businessId } }); router.push({ pathname: '/conversation/[id]', params: { id: c.id, title: to.name } }); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const send = async () => {
    setMsg(null);
    try {
      await api('/v1/ecosystem/intros', { body: { businessId: biz, targetBusinessId: target!.id, ...(connector ? { connectorBusinessId: connector.id } : {}), reason: reason.trim() } });
      setTarget(null); setConnector(null); setReason(''); setMsg({ tone: 'ok', text: t.inSent }); setTab('mine');
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const note = (i: Intro) => <Field label={t.inNoteOpt} value={notes[i.id] ?? ''} onChangeText={v => setNotes(n => ({ ...n, [i.id]: v }))} multiline maxLength={1500} testID="intro-note" />;
  const card = (i: Intro, buttons: React.ReactNode) => <Card key={i.id} testID="intro-row">
    <Eyebrow>{tx[`inSt_${i.status}`] ?? i.status}</Eyebrow>
    <P style={{ fontWeight: '700' }}>{`${i.requester.name} ${t.inTo} ${i.target.name}`}</P>
    <P style={{ fontSize: 14 }}>{i.reason}</P>
    <P muted style={{ fontSize: 13 }}>{`${i.connector ? `${t.inThrough} ${i.connector.name}` : t.inThroughOffice} · ${t.inAsked} ${day(i.createdAt, locale)}`}</P>
    {i.connectorNote ? <P style={{ fontSize: 13 }}>{`${t.inIntroducerNote}: ${i.connectorNote}`}</P> : null}
    {i.targetNote ? <P style={{ fontSize: 13 }}>{`${t.inReply}: ${i.targetNote}`}</P> : null}
    {buttons}
  </Card>;
  const lists = data && 'lists' in data ? data.lists! : null;
  const toMake = lists ? [...lists.toIntroduce, ...(lists.staffQueue ?? [])].filter((i, n, a) => a.findIndex(x => x.id === i.id) === n) : [];
  return (
    <Screen testID="introductions" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <P muted style={{ fontSize: 13 }}>{t.inNote}</P>
      <Row style={{ marginBottom: 8 }}>
        {([['matches', t.inTabMatches], ['ask', t.inTabAsk], ['mine', t.inTabMine], ['make', t.inTabMake]] as [Tab, string][]).map(([k, l]) => <Chip key={k} label={l} active={tab === k} onPress={() => { setMsg(null); setTab(k); }} testID={`intros-tab-${k}`} />)}
      </Row>
      {msg ? <Notice tone={msg.tone} testID="intros-msg">{msg.text}</Notice> : null}
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />

      {tab === 'matches' && data && 'matches' in data ? (data.matches!.length ? data.matches!.map(m => <Card key={m.businessId} testID="intro-match">
        <Eyebrow>{why(m.why)}</Eyebrow>
        <P style={{ fontWeight: '700' }}>{m.name}</P>
        <P muted style={{ fontSize: 13 }}>{[m.industry, m.city].filter(Boolean).join(' · ')}</P>
        <Row>
          <Button small title={t.inAsk} onPress={() => { setTarget({ id: m.businessId, name: m.name }); setTab('ask'); }} testID="intro-match-ask" />
          <Button small kind="line" title={t.inView} onPress={() => router.push(`/m/${m.slug}`)} />
        </Row>
      </Card>) : <P muted testID="intro-no-matches">{t.inNoMatches}</P>) : null}

      {tab === 'ask' ? <Card testID="intro-form">
        <H2>{t.inTabAsk}</H2>
        <BizPicker label={t.inWho} value={target} onChange={setTarget} exclude={[biz, connector?.id]} testID="intro-target" />
        <BizPicker label={t.inConnector} value={connector} onChange={setConnector} exclude={[biz, target?.id]} testID="intro-connector" />
        <P muted style={{ fontSize: 13 }}>{t.inOffice}</P>
        <Field label={t.inReason} value={reason} onChangeText={setReason} multiline maxLength={1500} testID="intro-reason" />
        <Button title={t.inSend} disabled={!target || reason.trim().length < 10} onPress={send} testID="intro-send" />
      </Card> : null}

      {tab === 'mine' && lists ? <>
        {!lists.sent.length && !lists.received.length ? <P muted testID="intro-none-mine">{t.inNoneMine}</P> : null}
        {lists.sent.map(i => card(i, ['requested', 'introduced'].includes(i.status) ? <Button small kind="line" title={t.inWithdraw} onPress={act(i, 'withdraw')} testID="intro-withdraw" />
          : i.status === 'accepted' ? <Button small title={`${t.inMessage} ${i.target.name}`} onPress={message(i.target)} testID="intro-message" /> : null))}
        {lists.received.length ? <H2>{t.inMadeToYou}</H2> : null}
        {lists.received.map(i => card(i, i.status === 'introduced' ? <>{note(i)}<Row>
          <Button small title={t.inGlad} onPress={act(i, 'accept')} testID="intro-accept" />
          <Button small kind="line" title={t.inPass} onPress={act(i, 'pass')} testID="intro-pass" />
        </Row></> : i.status === 'accepted' ? <Button small kind="line" title={`${t.inMessage} ${i.requester.name}`} onPress={message(i.requester)} testID="intro-message" /> : null))}
      </> : null}

      {tab === 'make' && lists ? (toMake.length ? toMake.map(i => card(i, i.status === 'requested' ? <>{note(i)}<Row>
        <Button small title={t.inMake} onPress={act(i, 'introduce')} testID="intro-make" />
        <Button small kind="line" title={t.inDecline} onPress={act(i, 'decline')} testID="intro-decline" />
      </Row></> : null)) : <P muted testID="intro-none-make">{t.inNoneMake}</P>) : null}
    </Screen>
  );
}

// Finds a member business by name in the directory (GET /v1/businesses?q=).
function BizPicker({ label, value, onChange, exclude, testID }: { label: string; value: Pick; onChange: (p: Pick) => void; exclude: (string | undefined)[]; testID: string }) {
  const { t } = useI18n();
  const [q, setQ] = useState(''); const [found, setFound] = useState<Business[] | null>(null);
  const search = async () => setFound((await api<{ businesses: Business[] }>(`/v1/businesses?limit=8&q=${encodeURIComponent(q.trim())}`)).businesses.filter(b => !exclude.includes(b.id)));
  if (value) return <ListItem testID={`${testID}-picked`} title={`${label}: ${value.name}`} right={<P muted onPress={() => onChange(null)}>{t.inChange}</P>} />;
  return <>
    <Field label={label} value={q} onChangeText={setQ} onSubmitEditing={search} testID={`${testID}-search`} />
    <Button small kind="line" title={t.search} disabled={!q.trim()} onPress={search} testID={`${testID}-search-go`} />
    {found?.map(b => <ListItem key={b.id} testID={`${testID}-pick`} title={b.name} subtitle={b.city} onPress={() => { onChange({ id: b.id, name: b.name }); setFound(null); setQ(''); }} />)}
  </>;
}
