import React from 'react';
import { router } from 'expo-router';
import { Screen, H1, P, Card, Button, Eyebrow, H2 } from '../src/components/ui';
import { useI18n } from '../src/lib/i18n';
import { useSession } from '../src/lib/session';

// The public Academy page, the same wording as the website's /academy: the course subjects, before the first courses open.
const CATS = ['start', 'funding', 'credit', 'gov', 'grants', 'sales', 'ai', 'social', 'realestate', 'construction', 'leadership', 'compliance', 'accounting', 'operations'] as const;

export default function Academy() {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { me } = useSession();
  return (
    <Screen testID="academy" edges={['bottom']}>
      <Eyebrow>{t.acEyebrow}</Eyebrow>
      <H1>{t.acTitle}</H1>
      <P muted>{t.acLede}</P>
      {CATS.map(k => <Card key={k} testID="ac-subject"><P style={{ fontWeight: '700' }}>{tx[`acCat_${k}`]}</P></Card>)}
      <Card testID="ac-empty"><H2>{t.acEmptyTitle}</H2><P muted>{t.acEmptyBody}</P></Card>
      {me?.businesses.length ? <Button kind="line" title={t.acOpenClassroom} onPress={() => router.push('/business/classroom')} testID="ac-classroom" /> : null}
    </Screen>
  );
}
