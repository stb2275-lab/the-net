import React, { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, P, H2, Row, Chip, LoadState, Card, Button, Notice, Eyebrow, Field } from '../../src/components/ui';
import { color } from '../../src/theme';
import { api, ApiError } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { MembersLine } from '../../src/components/membersline';
import { withMember } from '../../src/components/membergate';

// Members and map, the same as the website's /portal/members: the member list (/v1/classroom/members), members grouped by city
// (no street addresses), and local chapters (/v1/ecosystem/chapters) that an owner or manager can join or leave for the business.
type Member = { userId: string; businessId: string; name: string; headline: string | null; business: string; slug: string; city: string | null; region: string | null; industry: string | null };
type Chapter = { id: string; name: string; city: string | null; region: string | null; meets: string | null; status: string; lead: string | null; members: number; joined: boolean };
type Tab = 'members' | 'social' | 'map' | 'chapters';
const TABS: Tab[] = ['members', 'social', 'map', 'chapters'];
type Profile = { businessId: string; business: string; slug: string; person: string | null; city: string | null; region: string | null; industry: string | null; links: { platform: string; label: string; url: string }[] };

function Members() {
  const { t } = useI18n();
  const q = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(TABS.includes(q.tab as Tab) ? q.tab as Tab : 'members');
  const tabLabel: Record<Tab, string> = { members: t.mbTabMembers, social: t.msoTab, map: t.mbTabMap, chapters: t.mbTabChapters };
  return (
    <Screen testID="members" edges={['bottom']}>
      <P muted>{tab === 'chapters' ? t.mbChaptersNote : tab === 'social' ? t.msoNote : t.mbNote}</P>
      <MembersLine />
      <Row style={{ marginBottom: 8 }}>{TABS.map(k => <Chip key={k} label={tabLabel[k]} active={tab === k} onPress={() => setTab(k)} testID={`mb-tab-${k}`} />)}</Row>
      {tab === 'chapters' ? <Chapters /> : tab === 'social' ? <Social /> : <People map={tab === 'map'} />}
    </Screen>
  );
}

function People({ map }: { map: boolean }) {
  const { t } = useI18n();
  const [text, setText] = useState(''); const [query, setQuery] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const { data, error, loading, reload } = useLoad(() => api<{ members: Member[]; byCity: { place: string; count: number }[] }>(`/v1/classroom/members${query ? `?q=${encodeURIComponent(query)}` : ''}`), [query], `members-${query}`);
  const closed = error instanceof ApiError && error.status === 403;
  const message = async (m: Member) => {
    setErr(null);
    try { const c = await api<{ id: string }>('/v1/network/message-business', { body: { businessId: m.businessId } }); router.push({ pathname: '/conversation/[id]', params: { id: c.id, title: m.business } }); }
    catch (e) { setErr(errorText(e, t)); }
  };
  if (closed) return <Notice tone="info" testID="mb-closed">{t.mbClosed}</Notice>;
  const max = Math.max(1, ...(data?.byCity ?? []).map(c => c.count));
  return (
    <>
      <Field label={t.mbSearch} value={text} onChangeText={setText} onSubmitEditing={() => setQuery(text.trim())} returnKeyType="search" testID="mb-q" />
      <Button small kind="line" title={t.mbSearchBtn} onPress={() => setQuery(text.trim())} testID="mb-search" />
      {err ? <Notice tone="error" testID="mb-msg">{err}</Notice> : null}
      <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
      {data && !map ? (data.members.length ? data.members.map(m => (
        <Card key={m.userId + m.slug} testID="mb-card">
          <H2>{m.name}</H2>
          <P testID="mb-business">{m.business}</P>
          <P muted style={{ fontSize: 13 }}>{[m.industry, [m.city, m.region].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</P>
          {m.headline ? <P muted style={{ fontSize: 13 }}>{m.headline}</P> : null}
          <Row style={{ marginTop: 6 }}>
            <Button small kind="line" title={t.mbProfile} onPress={() => router.push(`/m/${m.slug}`)} testID="mb-profile" />
            <Button small kind="line" title={t.mbMessage} onPress={() => message(m)} testID="mb-message" />
            <Button small kind="line" title={t.mbRefer} onPress={() => router.push({ pathname: '/business/referrals', params: { to: m.businessId, toName: m.business } })} testID="mb-refer" />
          </Row>
        </Card>)) : <P muted testID="mb-none">{t.mbNone}</P>) : null}
      {data && map ? (
        <Card testID="mb-map">
          <H2>{t.mbWhere}</H2>
          <P muted style={{ fontSize: 13 }}>{t.mbWhereNote}</P>
          {data.byCity.length ? data.byCity.map(c => (
            <View key={c.place} testID="mb-city" style={{ marginTop: 8 }}>
              <P style={{ fontSize: 14 }}>{`${c.place === 'Location not listed' ? t.mbNoPlace : c.place} · ${c.count}`}</P>
              <View style={{ height: 10, borderRadius: 6, backgroundColor: color.ivory200 }}><View style={{ height: 10, borderRadius: 6, width: `${(c.count / max) * 100}%`, backgroundColor: color.gold500 }} /></View>
            </View>)) : <P muted>{t.mbNone}</P>}
        </Card>) : null}
    </>
  );
}

// Website RR-136 (C21-0157): Social profiles view (/v1/classroom/members/social). Member businesses in good standing that chose to list social
// accounts; the API keeps only links on each platform's own host, in a fixed platform order, with the business website last.
function Social() {
  const { t } = useI18n();
  const [text, setText] = useState(''); const [query, setQuery] = useState('');
  const [industry, setIndustry] = useState(''); const [platform, setPlatform] = useState('');
  const qs = new URLSearchParams(); if (query) qs.set('q', query); if (industry) qs.set('industry', industry); if (platform) qs.set('platform', platform);
  const { data, error, loading, reload } = useLoad(() => api<{ profiles: Profile[]; platforms: { key: string; label: string; count: number }[]; industries: string[]; total: number }>(`/v1/classroom/members/social?${qs}`),
    [query, industry, platform], `social-${qs}`);
  if (error instanceof ApiError && error.status === 403) return <Notice tone="info" testID="mb-closed">{t.mbClosed}</Notice>;
  return (
    <>
      <Field label={t.msoSearch} value={text} onChangeText={setText} onSubmitEditing={() => setQuery(text.trim())} returnKeyType="search" testID="mso-q" />
      <Button small kind="line" title={t.mbSearchBtn} onPress={() => setQuery(text.trim())} testID="mso-search" />
      {data?.industries.length ? <>
        <Eyebrow>{t.msoIndustry}</Eyebrow>
        <Row style={{ marginBottom: 6 }}>
          <Chip label={t.msoAllIndustries} active={!industry} onPress={() => setIndustry('')} testID="mso-industry-all" />
          {data.industries.map(i => <Chip key={i} label={i} active={industry === i} onPress={() => setIndustry(i)} testID="mso-industry" />)}
        </Row></> : null}
      {data ? <Row style={{ marginBottom: 8 }}>
        <Chip label={`${t.msoAllPlatforms} (${data.total})`} active={!platform} onPress={() => setPlatform('')} testID="mso-platform-all" />
        {data.platforms.map(p => <Chip key={p.key} label={`${p.label} (${p.count})`} active={platform === p.key} onPress={() => setPlatform(p.key)} testID={`mso-platform-${p.key}`} />)}
      </Row> : null}
      <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
      {data ? (data.profiles.length ? data.profiles.map(p => (
        <Card key={p.businessId} testID="mso-row" label={p.business}>
          <Text accessibilityRole="link" style={{ fontSize: 17, fontWeight: '700', color: color.emerald950, textDecorationLine: 'underline' }} onPress={() => router.push(`/m/${p.slug}`)} testID="mso-business">{p.business}</Text>
          {p.person ? <P style={{ fontSize: 14, marginBottom: 0 }}>{p.person}</P> : null}
          <P muted style={{ fontSize: 13 }}>{[p.industry, [p.city, p.region].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</P>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>{p.links.map(l => (
            <Text key={l.url} accessibilityRole="link" style={{ fontSize: 14, textDecorationLine: 'underline', color: color.emerald950 }} onPress={() => Linking.openURL(l.url)} testID={`mso-link-${l.platform}`}>{l.platform === 'website' ? t.msoWebsite : l.label}</Text>))}</View>
        </Card>)) : <P muted testID="mso-none">{t.msoNone}</P>) : null}
    </>
  );
}

function Chapters() {
  const { t } = useI18n();
  const { business } = useSession();
  const canJoin = !!business && ['owner', 'manager'].includes(business.role);
  const { data, error, loading, reload } = useLoad(() => api<{ chapters: Chapter[] }>(`/v1/ecosystem/chapters${business ? `?businessId=${business.id}` : ''}`).then(r => r.chapters), [business?.id], 'chapters');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null); const [busy, setBusy] = useState<string | null>(null);
  const status: Record<string, string> = { forming: t.mbSt_forming, active: t.mbSt_active, paused: t.mbSt_paused, closed: t.mbSt_closed };
  const join = async (c: Chapter) => {
    setMsg(null); setBusy(c.id);
    try { await api(`/v1/ecosystem/chapters/${c.id}/membership`, { body: { businessId: business!.id, join: !c.joined } }); setMsg({ tone: 'ok', text: c.joined ? t.mbLeft : t.mbJoined }); reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(null); }
  };
  return (
    <>
      {msg ? <Notice tone={msg.tone} testID="ch-msg">{msg.text}</Notice> : null}
      <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
      {data && !data.length ? <P muted testID="ch-none">{t.mbNoChapters}</P> : null}
      {data?.map(c => (
        <Card key={c.id} testID="ch-card">
          <Eyebrow>{status[c.status] ?? c.status}</Eyebrow>
          <H2>{c.name}</H2>
          <P muted style={{ fontSize: 13 }}>{[[c.city, c.region].filter(Boolean).join(', '), c.meets].filter(Boolean).join(' · ')}</P>
          <P style={{ fontSize: 13 }} testID="ch-meta">{`${c.members} ${c.members === 1 ? t.mbOneBiz : t.mbBizes}${c.lead ? ` · ${t.mbLedBy} ${c.lead}` : ''}`}</P>
          {canJoin && (c.status === 'forming' || c.status === 'active')
            ? <Button small kind={c.joined ? 'line' : 'gold'} busy={busy === c.id} title={c.joined ? t.mbLeave : t.mbJoin} onPress={() => join(c)} testID="ch-join" /> : null}
        </Card>))}
    </>
  );
}

export default withMember(Members, true);
