import React from 'react';
import { Linking, View } from 'react-native';
import { useAdImpression } from '../lib/impressions';
import { Card, Eyebrow, H2, P } from './ui';
import { api } from '../lib/api';
import { API_URL } from '../lib/config';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';

export type AdSlot = 'home' | 'feed' | 'events' | 'directory_footer' | 'spotlight' | 'communities' | 'products';
type Ad = { id: string; sponsor: string; headline: string; body: string | null; clickUrl: string };

// Website RR-124 (S25-0340, S25-0342, S25-0343): approved sponsored placements for one place, always labeled Sponsored.
// Shows nothing when no placement is running there. Tapping one goes through the API's click link, which counts the click and opens the sponsor's link.
export function SponsoredSlot({ slot }: { slot: AdSlot }) {
  const { t } = useI18n();
  const { data } = useLoad(() => api<{ ads: Ad[] }>(`/v1/governance/ads?slot=${slot}`, { auth: false }).then(r => r.ads).catch(() => [] as Ad[]), [slot]);
  if (!data?.length) return null;
  return <>{data.map(a => <AdCard key={a.id} a={a} />)}</>;
}

function AdCard({ a }: { a: Ad }) {
  const { t } = useI18n();
  // Website RR-127: counted as seen once at least half of it has been on screen for one second.
  const seenRef = useAdImpression(a.id);
  return <View ref={seenRef} collapsable={false}><Card testID="sponsored-ad" label={`${t.sponsored}: ${a.headline}`} onPress={() => Linking.openURL(`${API_URL}${a.clickUrl}`)}>
    <Eyebrow>{t.sponsored}</Eyebrow>
    <H2>{a.headline}</H2>
    {a.body ? <P muted>{a.body}</P> : null}
    <P style={{ fontSize: 14 }}>{a.sponsor}</P>
  </Card></View>;
}
