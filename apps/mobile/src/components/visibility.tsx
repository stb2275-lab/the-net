import React, { useState } from 'react';
import { View } from 'react-native';
import { Card, Chip, Row, Button, Field, Notice, P, H2 } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';
import { day } from '../lib/format';
import { color } from '../theme';

// The website's "Visibility from other members" on My Numbers (/portal/numbers, from GET /v1/economic/my-numbers): posts that featured the
// business, people reached as members entered it, new followers, inquiries and customers the member logged, reach by week, and the log
// form (POST /v1/economic/visibility-log). THE NET never estimates reach.
type Vis = { postsFeaturingYou: number; peopleReached: number; reachEntries: number; newFollowers: number; inquiriesLogged: number; customersLogged: number;
  reachByWeek: { weekOf: string; reach: number; shares: number }[] };
type Entry = { id: string; kind: 'inquiry' | 'customer'; who: string; source: string; loggedOn: string };

export function VisibilityCard({ biz }: { biz: string }) {
  const { t, locale } = useI18n();
  const v = useLoad(() => api<{ visibility: Vis | null }>(`/v1/economic/my-numbers?businessId=${biz}`).then(r => r.visibility), [biz], `visibility-${biz}`);
  const log = useLoad(() => api<{ entries: Entry[] }>(`/v1/economic/visibility-log?businessId=${biz}`).then(r => r.entries), [biz], `visibility-log-${biz}`);
  const [f, setF] = useState({ kind: 'inquiry' as 'inquiry' | 'customer', who: '', source: '' });
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const x = v.data;
  if (!x) return null;
  const n = (k: number) => k.toLocaleString(locale === 'es' ? 'es-US' : 'en-US');
  const max = Math.max(1, ...x.reachByWeek.map(w => w.reach));
  const save = async () => {
    setMsg(null);
    try { await api('/v1/economic/visibility-log', { body: { businessId: biz, kind: f.kind, who: f.who.trim(), source: f.source.trim() } }); setF({ ...f, who: '', source: '' }); setMsg({ tone: 'ok', text: t.vsLogged }); v.reload(); log.reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const tile = (num: string, label: string, id: string) => <Card testID={id} style={{ flexBasis: '47%', flexGrow: 1 }}><P style={{ fontSize: 22, fontWeight: '700' }}>{num}</P><P muted style={{ fontSize: 13 }}>{label}</P></Card>;
  return (
    <View testID="visibility">
      <H2>{t.vsTitle}</H2>
      <Row>
        {tile(n(x.postsFeaturingYou), t.vsPosts, 'vis-posts')}
        {tile(n(x.peopleReached), t.vsReached.replace('{n}', String(x.reachEntries)), 'vis-reached')}
        {tile(n(x.newFollowers), t.vsFollowers, 'vis-followers')}
        {tile(n(x.inquiriesLogged), t.vsInquiries.replace('{n}', String(x.customersLogged)), 'vis-inquiries')}
      </Row>
      <Card testID="vis-weeks">
        <H2>{t.vsWeekTitle}</H2>
        {x.reachByWeek.length ? x.reachByWeek.map(w => <View key={w.weekOf} testID="vis-week" style={{ marginBottom: 6 }}
          accessible accessibilityLabel={`${t.vsWeekOf.replace('{d}', day(w.weekOf, locale))}: ${n(w.reach)}`}>
          <P style={{ fontSize: 13 }}>{`${t.vsWeekOf.replace('{d}', day(w.weekOf, locale))} · ${n(w.reach)}`}</P>
          <View style={{ height: 10, backgroundColor: color.ivory200, borderRadius: 2 }}><View style={{ width: `${(w.reach / max) * 100}%`, height: 10, backgroundColor: color.gold500, borderRadius: 2 }} /></View>
        </View>) : <P muted testID="vis-no-weeks">{t.vsNoWeeks}</P>}
        <P muted style={{ fontSize: 13 }}>{t.vsReachNote}</P>
      </Card>
      <Card testID="vis-log">
        <H2>{t.vsLogTitle}</H2>
        {msg ? <Notice tone={msg.tone} testID="vis-log-msg">{msg.text}</Notice> : null}
        <P muted style={{ fontSize: 13 }}>{t.vsType}</P>
        <Row style={{ marginBottom: 8 }}>
          <Chip label={t.vsInquiry} active={f.kind === 'inquiry'} onPress={() => setF({ ...f, kind: 'inquiry' })} testID="vis-kind-inquiry" />
          <Chip label={t.vsCustomer} active={f.kind === 'customer'} onPress={() => setF({ ...f, kind: 'customer' })} testID="vis-kind-customer" />
        </Row>
        <Field label={t.vsWho} value={f.who} onChangeText={w => setF({ ...f, who: w })} maxLength={160} testID="vis-who" />
        <Field label={t.vsSource} value={f.source} onChangeText={s => setF({ ...f, source: s })} maxLength={120} testID="vis-source" />
        <Button small title={t.vsLog} disabled={f.who.trim().length < 2 || f.source.trim().length < 2} onPress={save} testID="vis-log-save" />
        {(log.data ?? []).slice(0, 6).map(e => <P key={e.id} style={{ fontSize: 13 }} testID="vis-entry">{`${e.kind === 'customer' ? t.vsCustomer : t.vsInquiry}: ${e.who} · ${e.source} · ${day(e.loggedOn, locale)}`}</P>)}
      </Card>
    </View>
  );
}
