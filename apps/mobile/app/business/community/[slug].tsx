import React, { useState } from 'react';
import { View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Screen, P, H1, H2, Row, LoadState, Card, Button, Notice, Eyebrow } from '../../../src/components/ui';
import { api } from '../../../src/lib/api';
import { useLoad } from '../../../src/lib/useLoad';
import { useI18n } from '../../../src/lib/i18n';
import { errorText } from '../../../src/lib/errors';
import { dateTime } from '../../../src/lib/format';
import { parseLink, routeFor } from '../../../src/lib/links';
import { color } from '../../../src/theme';

// One industry community, the same as the website's /portal/communities/<slug> (GET /v1/communities/:slug): its feed, open opportunities,
// events, the member directory with introductions and the referrals each business wants, sponsors, moderators and members. Moderators can
// remove a member; administrators name moderators and sponsors on the website.
type Detail = {
  community: { id: string; slug: string; name: string; description: string | null; status: string; industries: { id: number; name: string }[]; members: number; joined: boolean; canModerate: boolean; canManage: boolean; room: string | null };
  moderators: { userId: string; name: string }[];
  people: { userId: string; name: string; moderator: boolean }[];
  feed: { id: string; body: string; publishedAt: string | null; business: string | null; link: string }[];
  directory: { businessId: string; name: string; slug: string; city: string | null; referralsWanted: string | null; availability: string | null }[];
  events: { id: string; title: string; startsAt: string; venue: string | null; organizer: string | null; link: string }[];
  opportunities: { kind: string; title: string; detail: string | null; business: string; createdAt: string; link: string }[];
  sponsors: { businessId: string; name: string; label: string; link: string }[];
};
const KIND: Record<string, string> = { Barter: 'cmKind_barter', Wanted: 'cmKind_wanted', 'Job opening': 'cmKind_job' };

// Website links from the API open the matching phone screen.
const open = (link: string) => { const tg = parseLink('https://thenetdfw.com' + link); if (tg) router.push(routeFor(tg) as never); };

export default function CommunityScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { data, error, loading, reload } = useLoad(() => api<Detail>(`/v1/communities/${slug}`), [slug], 'community-' + slug);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null); setBusy(true);
    try { await fn(); setMsg({ tone: 'ok', text: ok }); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  if ((loading || error) && !data) return <Screen testID="community" edges={['bottom']}><LoadState loading={loading} error={error} onRetry={reload} hasData={false} /></Screen>;
  if (!data) return null;
  const c = data.community;
  const empty = (s: string, id: string) => <P muted style={{ fontSize: 13 }} testID={id}>{s}</P>;
  const line = { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: color.ivory200 };
  return (
    <Screen testID="community" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Stack.Screen options={{ title: c.name }} />
      <H1>{c.name}</H1>
      {c.description ? <P muted>{c.description}</P> : null}
      <P style={{ fontSize: 13 }} testID="cm-head">{`${t.cmIndustries}: ${c.industries.map(i => i.name).join(', ')} · ${c.members} ${c.members === 1 ? t.cmOneMember : t.cmMembers}${c.status === 'archived' ? ` · ${t.cmArchived}` : ''}`}</P>
      {msg ? <Notice tone={msg.tone} testID="cm-msg">{msg.text}</Notice> : null}
      <Row style={{ marginBottom: 8 }}>
        {c.status === 'active' ? <Button small kind={c.joined ? 'line' : 'gold'} busy={busy} title={c.joined ? t.cmLeaveCommunity : t.cmJoinCommunity}
          onPress={() => run(() => api(`/v1/communities/${c.id}/join`, { body: c.joined ? { leave: true } : {} }), c.joined ? t.cmLeft : t.cmJoined)} testID="cm-join" /> : null}
        {c.room ? <Button small kind="line" title={t.cmRoom} onPress={() => open(c.room!)} testID="cm-room" /> : null}
        <Button small kind="line" title={t.cmAll} onPress={() => router.push('/business/communities')} testID="cm-all" />
      </Row>
      {!c.room ? <P muted style={{ fontSize: 13 }} testID="cm-room-join">{t.cmRoomJoin}</P> : null}

      <H2>{t.cmFeed}</H2>
      <Card testID="cm-feed">{data.feed.length ? data.feed.map(p => <View key={p.id} style={line} testID="cm-post">
        <P muted style={{ fontSize: 12 }}>{`${p.business ?? t.cmMemberPost}${p.publishedAt ? ` · ${dateTime(p.publishedAt, locale)}` : ''}`}</P>
        <P>{p.body}</P>
        <P style={{ fontSize: 13, textDecorationLine: 'underline' }} accessibilityRole="link" onPress={() => open(p.link)} testID="cm-post-open">{t.cmOpenPost}</P>
      </View>) : empty(t.cmNoFeed, 'cm-no-feed')}</Card>

      <H2>{t.cmOpps}</H2>
      <Card testID="cm-opps">{data.opportunities.length ? data.opportunities.map((o, i) => <View key={i} style={line} testID="cm-opp">
        <Eyebrow>{tx[KIND[o.kind] ?? ''] ?? o.kind}</Eyebrow>
        <P style={{ fontWeight: '700', textDecorationLine: 'underline' }} accessibilityRole="link" onPress={() => open(o.link)}>{o.title}</P>
        <P muted style={{ fontSize: 13 }}>{`${o.business}${o.detail ? ` · ${o.detail}` : ''}`}</P>
      </View>) : empty(t.cmNoOpps, 'cm-no-opps')}</Card>

      <H2>{t.cmEvents}</H2>
      <Card testID="cm-events">{data.events.length ? data.events.map(e => <View key={e.id} style={line} testID="cm-event">
        <P style={{ fontWeight: '700', textDecorationLine: 'underline' }} accessibilityRole="link" onPress={() => open(e.link)}>{e.title}</P>
        <P muted style={{ fontSize: 13 }}>{[dateTime(e.startsAt, locale), e.venue, e.organizer].filter(Boolean).join(' · ')}</P>
      </View>) : empty(t.cmNoEvents, 'cm-no-events')}</Card>

      <H2>{t.cmDirectory}</H2>
      <P muted style={{ fontSize: 13 }}>{t.cmDirectoryNote}</P>
      <Card testID="cm-directory">{data.directory.length ? data.directory.map(b => <View key={b.businessId} style={line} testID="cm-business">
        <P style={{ fontWeight: '700', textDecorationLine: 'underline' }} accessibilityRole="link" onPress={() => router.push(`/m/${b.slug}`)}>{b.name}</P>
        {b.city ? <P muted style={{ fontSize: 13 }}>{b.city}</P> : null}
        <P style={{ fontSize: 13 }}>{`${t.cmWants}: ${b.referralsWanted || t.cmNotGiven} · ${t.cmAvailability}: ${b.availability ? tx[`avail_${b.availability}`] ?? b.availability : t.cmNotGiven}`}</P>
        <Row style={{ marginTop: 4 }}>
          <Button small kind="line" title={t.cmAskIntro} onPress={() => router.push({ pathname: '/business/introductions', params: { to: b.businessId, toName: b.name } })} testID="cm-intro" />
          <Button small kind="line" title={t.cmSendReferral} onPress={() => router.push({ pathname: '/business/referrals', params: { to: b.businessId, toName: b.name } })} testID="cm-referral" />
        </Row>
      </View>) : empty(t.cmNoDirectory, 'cm-no-directory')}</Card>

      <H2>{t.cmSponsors}</H2>
      <Card testID="cm-sponsors">{data.sponsors.length ? data.sponsors.map(s => <View key={s.businessId} style={line} testID="cm-sponsor">
        <P style={{ fontWeight: '700', textDecorationLine: 'underline' }} accessibilityRole="link" onPress={() => open(s.link)}>{s.name}</P>
        <P muted style={{ fontSize: 13 }}>{s.label}</P>
      </View>) : empty(t.cmNoSponsors, 'cm-no-sponsors')}</Card>

      <H2>{t.cmModerators}</H2>
      <Card testID="cm-moderators">{data.moderators.length ? data.moderators.map(m => <P key={m.userId} testID="cm-moderator">{m.name}</P>) : empty(t.cmNoModerators, 'cm-no-moderators')}</Card>

      <H2>{t.cmPeople}</H2>
      <Card testID="cm-people">{data.people.length ? data.people.map(p => <View key={p.userId} style={line} testID="cm-person">
        <P>{`${p.name}${p.moderator ? ` (${t.cmModerator})` : ''}`}</P>
        {c.canModerate && !p.moderator ? <Button small kind="danger" busy={busy} title={t.cmRemove} onPress={() => run(() => api(`/v1/communities/${c.id}/members/${p.userId}/remove`, { body: {} }), t.cmRemoved)} testID="cm-remove" /> : null}
      </View>) : empty(t.cmNoPeople, 'cm-no-people')}</Card>
      {c.canManage ? <P muted style={{ fontSize: 13 }} testID="cm-manage-web">{t.cmManageWeb}</P> : null}
    </Screen>
  );
}
