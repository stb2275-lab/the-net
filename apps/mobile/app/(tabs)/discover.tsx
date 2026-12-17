import React, { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { Screen, H1, H2, P, Field, ListItem, LoadState, Button, Row } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import type { Business } from '../../src/lib/types';

export default function DiscoverTab() {
  const { t } = useI18n();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => { const h = setTimeout(() => setQuery(q.trim()), 350); return () => clearTimeout(h); }, [q]);
  const { data, error, loading, offline, reload } = useLoad(() => api<{ businesses: Business[] }>(`/v1/businesses?limit=40${query ? '&q=' + encodeURIComponent(query) : ''}`).then(r => r.businesses), [query], query ? undefined : 'directory');
  return (
    <Screen testID="discover" refreshing={loading} onRefresh={reload}>
      <H1>{t.discoverTitle}</H1>
      <Row>
        <Button small kind="dark" title={t.events} onPress={() => router.push('/events')} testID="discover-events" />
        <Button small kind="dark" title={t.spotlightHistory} onPress={() => router.push('/spotlight')} testID="discover-spotlight" />
      </Row>
      <H2>{t.directory}</H2>
      <Field label={t.searchMembers} value={q} onChangeText={setQ} testID="directory-search" autoCorrect={false} returnKeyType="search" />
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data && !data.length ? <P muted>{t.noMembers}</P> : null}
      {data?.map(b => <ListItem key={b.id} testID="directory-row" title={b.name + (b.verified ? ` · ${t.verified}` : '')} subtitle={[b.city, b.summary].filter(Boolean).join(' · ')} onPress={() => router.push(`/m/${b.slug}`)} />)}
    </Screen>
  );
}
