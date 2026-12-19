import React from 'react';
import { Linking, View } from 'react-native';
import { router } from 'expo-router';
import { Screen, H1, H2, P, Card, Button, Row, LoadState, Eyebrow } from '../src/components/ui';
import { api } from '../src/lib/api';
import { useLoad } from '../src/lib/useLoad';
import { useI18n } from '../src/lib/i18n';
import { useSession } from '../src/lib/session';
import { ShareExplained } from '../src/components/shareexplained';
import { WEB_URL } from '../src/lib/config';
import { color } from '../src/theme';

// Share Scoreboard for every visitor, the same as the website's /scoreboard (GET /v1/spotlight/scoreboard/public, website RR-93):
// member businesses ranked by how many other members they shared this month, Central time, with the plain explanation of a share.
type Leader = { name: string; slug: string; given: number; membersFeatured: number; received: number };

export const monthLabel = (m: string, locale: string) => new Date(`${m.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString(locale === 'es' ? 'es-US' : 'en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export default function Scoreboard() {
  const { t, locale } = useI18n();
  const { me } = useSession();
  const { data, error, loading, reload } = useLoad(() => api<{ month: string; leaders: Leader[] }>('/v1/spotlight/scoreboard/public', { auth: false }), [], 'scoreboard-public');
  const one = (n: number, a: string, b: string) => `${n} ${n === 1 ? a : b}`;
  return (
    <Screen testID="scoreboard" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Eyebrow>{t.sbTitle}</Eyebrow>
      <H1>{t.sbHeadline}</H1>
      <P muted>{t.sbLede}</P>
      <ShareExplained />
      {(loading || error) && !data ? <LoadState loading={loading} error={error} onRetry={reload} hasData={false} /> : data ? (
        <Card testID="public-scoreboard">
          <H2>{`${t.sbLeadersFor} ${monthLabel(data.month, locale)}`}</H2>
          {data.leaders.length ? data.leaders.map((l, i) => <View key={l.slug} testID="leader" style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: color.ivory200 }}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <P style={{ fontWeight: '700', textDecorationLine: 'underline' }} accessibilityRole="link" onPress={() => router.push(`/m/${l.slug}`)}>{`${i + 1}. ${l.name}`}</P>
              <P muted style={{ fontSize: 13 }}>{`${one(l.membersFeatured, t.sbMember, t.sbMembers)} ${t.sbFeatured} · ${one(l.received, t.sbShare, t.sbShares)} ${t.sbReceived}`}</P>
            </View>
            <P style={{ fontWeight: '700' }}>{one(l.given, t.sbShare, t.sbShares)}</P>
          </View>) : <P muted testID="scoreboard-none">{t.sbNone}</P>}
        </Card>) : null}
      <Row style={{ marginTop: 8 }}>
        <Button small title={t.sbRecord} onPress={() => router.push(me ? '/business/shares' : '/sign-in')} testID="scoreboard-record" />
        {!me ? <Button small kind="line" title={t.sbJoin} onPress={() => Linking.openURL(`${WEB_URL}/join`)} testID="scoreboard-join" /> : null}
      </Row>
    </Screen>
  );
}
