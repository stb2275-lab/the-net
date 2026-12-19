import React from 'react';
import { Linking } from 'react-native';
import { router } from 'expo-router';
import { Card, Eyebrow, H2, P, Row, Button } from './ui';
import { useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';
import { WEB_URL } from '../lib/config';

/** Website RR-187: shown to visitors where the preview stops. Joining is paid and happens on the website (card on Stripe's page). */
export function JoinTeaser({ title, body }: { title: string; body: string }) {
  const { t } = useI18n();
  const { me } = useSession();
  return (
    <Card testID="join-teaser">
      <Eyebrow>{t.jtEyebrow}</Eyebrow>
      <H2>{title}</H2>
      <P>{body}</P>
      <Row>
        <Button small kind="gold" title={t.jtApply} onPress={() => Linking.openURL(me ? `${WEB_URL}/join/pay` : `${WEB_URL}/join`)} testID="join-apply" />
        {me ? null : <Button small kind="line" title={t.jtSignIn} onPress={() => router.push('/sign-in')} testID="join-sign-in" />}
      </Row>
    </Card>
  );
}
