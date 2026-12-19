import React, { useState } from 'react';
import { router } from 'expo-router';
import { Linking } from 'react-native';
import { Screen, P, H2, Chip, Row, LoadState, Card, Button, Field, Notice, ListItem } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { ShareExplained } from '../../src/components/shareexplained';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { day } from '../../src/lib/format';
import type { Business } from '../../src/lib/types';
import { withMember } from '../../src/components/membergate';

type Mine = { given: number; membersFeatured: number; received: number; reachGiven: number; reachReceived: number };
type Share = { id: string; featured: { businessId: string; name: string }; platform: string; url: string; reach: number | null; createdAt: string };
const PLATFORMS: [string, string][] = [['linkedin', 'LinkedIn'], ['facebook', 'Facebook'], ['instagram', 'Instagram'], ['x', 'X'], ['tiktok', 'TikTok'], ['youtube', 'YouTube'], ['email', 'Email'], ['other', '']];

// Members putting each other in front of their audiences: the member records the public link of a post that features another member business,
// with the reach the platform shows. Same records as the website's Share Scoreboard (/v1/spotlight/scoreboard and /shares); the ranked leaders list is not shown here.
function Shares() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const biz = business?.id;
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [q, setQ] = useState(''); const [found, setFound] = useState<Business[] | null>(null); const [who, setWho] = useState<Business | null>(null);
  const [platform, setPlatform] = useState('linkedin'); const [url, setUrl] = useState(''); const [reach, setReach] = useState('');
  const [edit, setEdit] = useState<Record<string, string>>({});
  const { data, error, loading, offline, reload } = useLoad(async () => {
    const [sb, log] = await Promise.all([api<{ month: string; mine: Mine | null }>(`/v1/spotlight/scoreboard?businessId=${biz}`), api<{ shares: Share[] }>(`/v1/spotlight/shares?businessId=${biz}`)]);
    return { mine: sb.mine, shares: log.shares };
  }, [biz], `shares-${biz}`);
  const run = (f: () => Promise<unknown>, ok: string) => async () => { setMsg(null); try { await f(); setMsg({ tone: 'ok', text: ok }); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } };
  const search = async () => { setFound((await api<{ businesses: Business[] }>(`/v1/businesses?limit=8&q=${encodeURIComponent(q.trim())}`)).businesses.filter(b => b.id !== biz)); };
  const record = run(async () => {
    await api('/v1/spotlight/shares', { body: { businessId: biz, featuredBusinessId: who!.id, platform, url: url.trim(), ...(reach ? { reach: Number(reach) } : {}) } });
    setWho(null); setFound(null); setQ(''); setUrl(''); setReach('');
  }, t.shareRecorded);
  const pl = (k: string) => PLATFORMS.find(p => p[0] === k)?.[1] || t.platformOther;
  const n = (v: number) => v.toLocaleString(locale === 'es' ? 'es-US' : 'en-US');
  if (!biz) return <Screen testID="shares" edges={['bottom']}><Notice>{t.noBusiness}</Notice></Screen>;
  return (
    <Screen testID="shares" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <P muted style={{ fontSize: 13 }}>{t.sharesNote}</P>
      <ShareExplained />
      <Button small kind="line" title={t.sbLeaders} onPress={() => router.push('/scoreboard')} testID="shares-leaders" />
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data?.mine ? <Card testID="shares-mine">
        <P testID="shares-given">{`${t.sharesGiven}: ${data.mine.given}`}</P>
        <P testID="shares-featured">{`${t.membersFeatured}: ${data.mine.membersFeatured}`}</P>
        <P testID="shares-received">{`${t.sharesReceived}: ${data.mine.received}`}</P>
        <P testID="shares-reach-given">{`${t.reachGiven}: ${n(data.mine.reachGiven)}`}</P>
        <P testID="shares-reach-received">{`${t.reachReceived}: ${n(data.mine.reachReceived)}`}</P>
      </Card> : null}
      {msg ? <Notice tone={msg.tone} testID="shares-msg">{msg.text}</Notice> : null}
      <Card testID="share-form">
        <H2>{t.recordShare}</H2>
        {who ? <P testID="share-who" onPress={() => setWho(null)}>{`${t.memberShared}: ${who.name}`}</P> : <>
          <Field label={t.memberShared} value={q} onChangeText={setQ} onSubmitEditing={search} testID="share-search" />
          <Button small kind="line" title={t.search} disabled={!q.trim()} onPress={search} testID="share-search-go" />
          {found?.map(b => <ListItem key={b.id} testID="share-pick" title={b.name} subtitle={b.city} onPress={() => setWho(b)} />)}
        </>}
        <P muted style={{ fontSize: 13 }}>{t.whereShared}</P>
        <Row style={{ marginBottom: 8 }}>{PLATFORMS.map(([k]) => <Chip key={k} label={pl(k)} active={platform === k} onPress={() => setPlatform(k)} testID={`share-pl-${k}`} />)}</Row>
        <Field label={t.postLink} value={url} onChangeText={setUrl} autoCapitalize="none" keyboardType="url" maxLength={500} testID="share-url" />
        <Field label={t.reachOnPost} value={reach} onChangeText={v => setReach(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={10} testID="share-reach" />
        <P muted style={{ fontSize: 13 }}>{t.reachNote}</P>
        <Button title={t.recordShare} disabled={!who || !url.trim().startsWith('https://')} onPress={record} testID="share-record" />
      </Card>
      {data ? <Card testID="share-log">
        <H2>{t.yourShares}</H2>
        {data.shares.length ? data.shares.map(x => <Card key={x.id} testID="share-row">
          <P style={{ fontWeight: '700' }}>{`${t.youShared} ${x.featured.name}`}</P>
          <P muted style={{ fontSize: 13 }} accessibilityRole="link" onPress={() => Linking.openURL(x.url)}>{`${pl(x.platform)} · ${day(x.createdAt, locale)} · ${x.reach == null ? t.reachNotEntered : `${t.reachLabel} ${n(Number(x.reach))}`}`}</P>
          <Field label={t.reachLabel} value={edit[x.id] ?? ''} onChangeText={v => setEdit(e => ({ ...e, [x.id]: v.replace(/\D/g, '') }))} keyboardType="number-pad" maxLength={10} testID="share-reach-edit" />
          <Button small kind="line" title={t.updateReach} disabled={!edit[x.id]} onPress={run(async () => { await api(`/v1/spotlight/shares/${x.id}`, { method: 'PATCH', body: { reach: Number(edit[x.id]) } }); setEdit(e => ({ ...e, [x.id]: '' })); }, t.shareRecorded)} testID="share-reach-save" />
        </Card>) : <P muted testID="shares-empty">{t.noShares}</P>}
      </Card> : null}
    </Screen>
  );
}

export default withMember(Shares, true);
