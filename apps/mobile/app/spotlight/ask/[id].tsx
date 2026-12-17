import React from 'react';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Screen, Eyebrow, H1, P, Button, LoadState, Notice } from '../../../src/components/ui';
import { AskBusiness } from '../../../src/components/askbusiness';
import { api } from '../../../src/lib/api';
import { useLoad } from '../../../src/lib/useLoad';
import { useI18n } from '../../../src/lib/i18n';
import type { Spotlight } from '../../../src/lib/types';

// Ask a Spotlight business a question, the same as the website's /spotlight/ask/<id> (RR-86). The question becomes a lead in the featured business's CRM.
export default function SpotlightAsk() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useI18n();
  const { data, error, loading, offline, reload } = useLoad(async () => {
    const [cur, hist] = await Promise.all([api<{ features: Spotlight[] }>('/v1/spotlight/features?limit=60', { auth: false }), api<{ features: Spotlight[] }>('/v1/spotlight/features/history?limit=120', { auth: false })]);
    return [...cur.features, ...hist.features].find(x => x.id === id) ?? null;
  }, [id]);
  return (
    <Screen testID="spotlight-ask" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Stack.Screen options={{ title: t.spotlightOfMonth }} />
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data ? <>
        <Eyebrow>{t.spotlightOfMonth}</Eyebrow>
        <H1>{t.askTitle.replace('{name}', data.business.name)}</H1>
        <P muted>{data.headline}</P>
        <AskBusiness name={data.business.name} featureId={data.id} />
        <Button kind="line" title={`${t.meet} ${data.business.name}`} onPress={() => router.push(`/m/${data.business.slug}`)} testID="spotlight-ask-meet" />
      </> : !loading && !error ? <Notice tone="error" testID="spotlight-ask-missing">{t.askMissing}</Notice> : null}
    </Screen>
  );
}
