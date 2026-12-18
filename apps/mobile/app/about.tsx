import React from 'react';
import { Linking } from 'react-native';
import { router } from 'expo-router';
import { Screen, H1, H2, P, Card, Button, Eyebrow, Row } from '../src/components/ui';
import { useI18n } from '../src/lib/i18n';
import { useSession } from '../src/lib/session';
import { WEB_URL } from '../src/lib/config';

// About THE NET, the same wording as the website's /about, for every visitor.
const POINTS = ['application', 'visibility', 'revenue', 'private', 'community', 'exchange'] as const;

export default function About() {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { me } = useSession();
  return (
    <Screen testID="about" edges={['bottom']}>
      <Eyebrow>{t.abEyebrow}</Eyebrow>
      <H1>{t.abTitle}</H1>
      <P muted>{t.abLede}</P>
      {POINTS.map(k => (
        <Card key={k} testID="ab-point">
          <H2>{tx[`ab_${k}_t`]}</H2>
          <P style={{ fontSize: 14 }}>{tx[`ab_${k}_b`]}</P>
        </Card>))}
      <Row>
        {!me ? <Button small kind="gold" title={t.sbJoin} onPress={() => Linking.openURL(`${WEB_URL}/join`)} testID="ab-join" /> : null}
        <Button small kind="line" title={t.discoverContact} onPress={() => router.push('/contact')} testID="ab-contact" />
      </Row>
    </Screen>
  );
}
