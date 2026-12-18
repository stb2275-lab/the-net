import React from 'react';
import { Linking } from 'react-native';
import { router } from 'expo-router';
import { Screen, H1, H2, P, Card, Button, LoadState, Eyebrow, Row } from '../src/components/ui';
import { api } from '../src/lib/api';
import { useLoad } from '../src/lib/useLoad';
import { useI18n } from '../src/lib/i18n';
import { clipPlatform } from '../src/lib/clips';

// The Event Gallery for every visitor, the same as the website's /media (GET /v1/spotlight/clips?limit=12): approved member clips,
// newest first. Each clip opens on its own platform.
type Clip = { id: string; title: string; url: string; caption: string | null; business: { name: string; slug: string } };

export default function Media() {
  const { t } = useI18n();
  const { data, error, loading, reload } = useLoad(() => api<{ clips: Clip[] }>('/v1/spotlight/clips?limit=12', { auth: false }).then(r => r.clips), [], 'media-clips');
  return (
    <Screen testID="media" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Eyebrow>{t.mdEyebrow}</Eyebrow>
      <H1>{t.mdTitle}</H1>
      <P muted>{t.mdLede}</P>
      {(loading || error) && !data ? <LoadState loading={loading} error={error} onRetry={reload} hasData={false} /> : null}
      {data && !data.length ? <Card testID="md-none"><H2>{t.mdNone}</H2><P muted>{t.mdNoneNote}</P></Card> : null}
      {data?.map(c => {
        const pf = clipPlatform(c.url);
        return (
          <Card key={c.id} testID="md-clip">
            {pf ? <P testID="md-platform" style={{ fontSize: 12, fontWeight: "700", letterSpacing: 1 }}>{pf}</P> : null}
            <H2>{c.business.name}</H2>
            <P muted style={{ fontSize: 14 }}>{c.title}</P>
            {c.caption ? <P style={{ fontSize: 14 }}>{c.caption}</P> : null}
            <Row style={{ marginTop: 6 }}>
              <Button small kind="gold" title={pf ? `${t.mdPlayOn} ${pf}` : t.mdPlay} onPress={() => Linking.openURL(c.url)} testID="md-play" />
              <Button small kind="line" title={t.mdBusiness} onPress={() => router.push(`/m/${c.business.slug}`)} testID="md-business" />
            </Row>
          </Card>);
      })}
      <Card testID="md-shows">
        <H2>{t.mdShows}</H2>
        <P>{`Beyond Potential Podcast · ${t.mdHost}`}</P>
        <P>{`Joseph Jones Podcast · ${t.mdHost}`}</P>
        <P muted style={{ fontSize: 13 }}>{`${t.mdSwap} · ${t.mdSwapNote}`}</P>
      </Card>
    </Screen>
  );
}
