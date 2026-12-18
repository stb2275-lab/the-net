import React from 'react';
import { Linking, Text } from 'react-native';
import { router } from 'expo-router';
import { Screen, H1, H2, P, Card, Button, Eyebrow } from '../src/components/ui';
import { useI18n } from '../src/lib/i18n';
import { useSession } from '../src/lib/session';
import { WEB_URL } from '../src/lib/config';
import { color } from '../src/theme';

// The public Community page, the same wording as the website's /community: what the network offers between meetings and the nine levels.
const FEATURES: [string, string | null][] = [['feed', '/feed'], ['classroom', '/academy'], ['calendar', '/events'], ['members', '/discover'], ['levels', null], ['library', null]];
const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

export default function Community() {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { me } = useSession();
  return (
    <Screen testID="community" edges={['bottom']}>
      <Eyebrow>{t.cyEyebrow}</Eyebrow>
      <H1>{t.cyTitle}</H1>
      <P muted>{t.cyLede}</P>
      {FEATURES.map(([k, to]) => <Card key={k} testID="cy-feature" onPress={to ? () => router.push(to as '/feed') : undefined}>
        <H2>{tx[`cy_${k}_t`]}</H2><P style={{ fontSize: 14 }}>{tx[`cy_${k}_b`]}</P></Card>)}
      <Eyebrow>{t.cyLevelsEyebrow}</Eyebrow>
      <H2>{t.cyLevelsTitle}</H2>
      {LEVELS.map(n => <Card key={n} testID="cy-level"><Text style={{ fontFamily: 'Georgia', fontSize: 28, color: color.gold700 }}>{n}</Text><P style={{ fontWeight: '700' }}>{tx[`cyLevel_${n}`]}</P></Card>)}
      {!me ? <Button kind="gold" title={t.cyJoin} onPress={() => Linking.openURL(`${WEB_URL}/join`)} testID="cy-join" /> : null}
    </Screen>
  );
}
