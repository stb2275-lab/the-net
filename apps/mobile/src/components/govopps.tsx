import React from 'react';
import { Linking } from 'react-native';
import { router } from 'expo-router';
import { Screen, H1, H2, P, Card, Button, LoadState, Eyebrow, Notice } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { dateTime, money } from '../lib/format';

// Open government bids or grants posted in the industry communities, for every visitor, the same as the website's /government-bids and
// /grant-opportunities (GET /v1/communities/public/opportunities, website RR-100). Each one links to its official source and shows when a
// moderator last checked it. Members track bids and save grants from the community pages.
type O = { id: string; community: string; title: string; issuer: string; level: string | null; number: string | null; sourceUrl: string; dueAt: string | null;
  estValueCents: number | null; summary: string | null; sourceCheckedAt: string };

export function GovOpps({ kind }: { kind: 'bid' | 'grant' }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const bid = kind === 'bid';
  const { data, error, loading, reload } = useLoad(() => api<{ opportunities: O[] }>(`/v1/communities/public/opportunities?kind=${kind}`, { auth: false }).then(r => r.opportunities), [kind], `public-opps-${kind}`);
  return (
    <Screen testID={bid ? 'public-bids' : 'public-grants'} refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Eyebrow>{bid ? t.pubBidEyebrow : t.pubGrantEyebrow}</Eyebrow>
      <H1>{bid ? t.pubBidTitle : t.pubGrantTitle}</H1>
      <P muted>{bid ? t.pubBidLede : t.pubGrantLede}</P>
      <Notice>{t.pubOppNotice}</Notice>
      {(loading || error) && !data ? <LoadState loading={loading} error={error} onRetry={reload} hasData={false} /> : null}
      {data && !data.length ? <Card testID="pub-opp-none"><H2>{bid ? t.pubBidNone : t.pubGrantNone}</H2><P muted>{bid ? t.pubBidNoneNote : t.pubGrantNoneNote}</P></Card> : null}
      {data?.map(o => (
        <Card key={o.id} testID="pub-opp">
          <H2>{o.title}</H2>
          <P muted style={{ fontSize: 13 }}>{[o.issuer, o.level ? tx[`bdLvl_${o.level}`] ?? o.level : null, o.number, o.dueAt ? `${t.cmDue} ${dateTime(o.dueAt, locale)}` : null,
            o.estValueCents != null ? `${t.cmEstimated} ${money(o.estValueCents, locale)}` : null].filter(Boolean).join(' · ')}</P>
          {o.summary ? <P style={{ fontSize: 14 }}>{o.summary}</P> : null}
          <P style={{ fontSize: 13, textDecorationLine: 'underline' }} accessibilityRole="link" onPress={() => Linking.openURL(o.sourceUrl)} testID="pub-opp-source">{t.cmOfficial}</P>
          <P muted style={{ fontSize: 13 }} testID="pub-opp-checked">{`${t.cmChecked} ${dateTime(o.sourceCheckedAt, locale)} · ${o.community} ${t.pubCommunity}`}</P>
        </Card>))}
      <P muted style={{ fontSize: 13 }}>{bid ? t.pubBidFoot : t.pubGrantFoot}</P>
      <Button small kind="line" title={t.pubCmEyebrow} onPress={() => router.push('/communities')} testID="pub-opp-communities" />
    </Screen>
  );
}
