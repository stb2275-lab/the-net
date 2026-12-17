import React from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { Screen, Eyebrow, H1, H2, P, Card, Button, LoadState, Row } from '../../src/components/ui';
import { SpotlightCard, TallyCard, EventCard, CreatePostButton } from '../../src/components/blocks';
import { DailyDashboard, type Daily } from '../../src/components/dashboard';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import type { EventRow, Network, Spotlight } from '../../src/lib/types';
import { color } from '../../src/theme';

type Home = { spotlights: Spotlight[]; network: Network | null; sponsors: { name: string; slug: string; tier: string }[]; events: EventRow[]; daily: Daily | null };

// Mobile home page. The Spotlight of the Month comes from the app channel, so a spotlight an administrator marks
// "Mobile application visibility" appears here automatically when the scheduler publishes it.
export default function HomeTab() {
  const { t } = useI18n();
  const { me, business } = useSession();
  const { data, error, loading, offline, reload } = useLoad<Home>(async () => {
    const [sp, rev, spons, ev, daily] = await Promise.all([
      api<{ features: Spotlight[] }>('/v1/spotlight/features?channel=app&limit=1', { auth: false }),
      api<{ network: Network }>('/v1/revenue-reports/network', { auth: false }).catch(() => null),
      api<{ sponsors: Home['sponsors'] }>('/v1/spotlight/sponsors/current', { auth: false }).catch(() => ({ sponsors: [] })),
      api<{ events: EventRow[] }>(`/v1/events?limit=12&from=${encodeURIComponent(new Date().toISOString())}`),
      business ? api<Daily>(`/v1/dashboard?businessId=${business.id}`).catch(() => null) : Promise.resolve(null),
    ]);
    return { spotlights: sp.features, network: rev?.network ?? null, sponsors: spons.sponsors, events: ev.events.filter(e => e.status !== 'canceled').slice(0, 3), daily };
  }, [me?.user.id, business?.id], 'home');
  return (
    <View style={{ flex: 1 }}>
      <Screen testID="home" refreshing={loading} onRefresh={reload}>
        <View style={{ backgroundColor: color.emerald950, margin: -20, marginBottom: 20, padding: 24, paddingTop: 28 }}>
          <Text style={{ fontFamily: 'Georgia', color: color.gold400, fontSize: 30, letterSpacing: 2 }}>THE NET</Text>
          <Text style={{ color: color.ivory200, fontSize: 14, marginTop: 6 }}>{t.tagline}</Text>
          {me ? <Text testID="welcome" style={{ color: color.ivory50, fontSize: 16, marginTop: 14 }}>{me.user.displayName}</Text>
            : <Row style={{ marginTop: 12 }}><Button small title={t.signIn} onPress={() => router.push('/sign-in')} testID="home-sign-in" /></Row>}
        </View>
        <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
        {data ? <>
          {me && data.daily ? <DailyDashboard d={data.daily} /> : null}
          <H2>{t.spotlightOfMonth}</H2>
          {data.spotlights[0] ? <SpotlightCard x={data.spotlights[0]} /> : <Card testID="no-spotlight"><P muted>{t.noSpotlight}</P>
            <Button kind="line" small title={t.spotlightHistory} onPress={() => router.push('/spotlight')} /></Card>}
          <TallyCard n={data.network} />
          {data.sponsors.length ? <Card testID="sponsors">
            <Eyebrow>{t.sponsors} · {t.sponsored}</Eyebrow>
            {data.sponsors.map(sp => <Text key={sp.slug} testID="sponsor-link" accessibilityRole="link" onPress={() => router.push(`/sponsors/${sp.slug}`)} style={{ fontSize: 16, color: color.emerald950, paddingVertical: 4 }}>{sp.name} <Text style={{ color: color.inkSoft, fontSize: 13 }}>{sp.tier}</Text></Text>)}
          </Card> : null}
          <Row style={{ justifyContent: 'space-between' }}><H2>{t.upcomingEvents}</H2><Text accessibilityRole="link" onPress={() => router.push('/events')} style={{ color: color.gold700, fontWeight: '700' }}>{t.seeAll}</Text></Row>
          {data.events.length ? data.events.map(e => <EventCard key={e.id} e={e} />) : <P muted>{t.noEvents}</P>}
        </> : null}
      </Screen>
      {me ? <CreatePostButton /> : null}
    </View>
  );
}
