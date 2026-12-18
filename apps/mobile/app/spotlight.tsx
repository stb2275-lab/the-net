import React from 'react';
import { router } from 'expo-router';
import { Screen, H2, P, ListItem, LoadState } from '../src/components/ui';
import { SpotlightCard } from '../src/components/blocks';
import { api } from '../src/lib/api';
import { useLoad } from '../src/lib/useLoad';
import { useI18n } from '../src/lib/i18n';
import { monthLabel } from '../src/lib/format';
import type { Spotlight } from '../src/lib/types';
import { SponsoredSlot } from '../src/components/sponsored';

// Current spotlight (app channel) in full, then the permanent Spotlight History by month.
export default function SpotlightScreen() {
  const { t, locale } = useI18n();
  const { data, error, loading, offline, reload } = useLoad(async () => {
    const [cur, hist] = await Promise.all([api<{ features: Spotlight[] }>('/v1/spotlight/features?channel=app&limit=6', { auth: false }), api<{ features: Spotlight[] }>('/v1/spotlight/features/history?limit=120', { auth: false })]);
    return { cur: cur.features, past: hist.features.filter(h => !cur.features.some(c => c.id === h.id)) };
  }, [], 'spotlight');
  return (
    <Screen testID="spotlight" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data ? <>
        {data.cur.length ? data.cur.map(x => <SpotlightCard key={x.id} x={x} full />) : <P muted>{t.noSpotlight}</P>}
        <H2>{t.spotlightHistory}</H2>
        {data.past.length ? data.past.map(x => <ListItem key={x.id} testID="history-row" title={`${monthLabel(x.month, locale)} · ${x.business.name}`} subtitle={x.headline} onPress={() => router.push(`/m/${x.business.slug}`)} />)
          : <P muted>{t.noSpotlight}</P>}
      </> : null}
    <SponsoredSlot slot="spotlight" />
      </Screen>
  );
}
