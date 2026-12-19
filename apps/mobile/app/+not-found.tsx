import React from 'react';
import { router } from 'expo-router';
import { Screen, H1, Button } from '../src/components/ui';
import { useI18n } from '../src/lib/i18n';

export default function NotFound() {
  const { t } = useI18n();
  return <Screen testID="not-found"><H1>{t.notFound}</H1><Button title={t.goHome} onPress={() => router.replace('/')} /></Screen>;
}
