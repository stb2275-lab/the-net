import React, { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { Screen, H1, H2, P, Field, ListItem, LoadState, Button, Row } from '../../src/components/ui';
import { api, ApiError } from '../../src/lib/api';
import { cacheGet, cacheSet } from '../../src/lib/storage';
import { usePaged } from '../../src/lib/usePaged';
import { useI18n } from '../../src/lib/i18n';
import type { Business } from '../../src/lib/types';
import { SponsoredSlot } from '../../src/components/sponsored';

export default function DiscoverTab() {
  const { t } = useI18n();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => { const h = setTimeout(() => setQuery(q.trim()), 350); return () => clearTimeout(h); }, [q]);
  const [offline, setOffline] = useState(false);
  // The first page of the full directory is kept on the phone for offline use.
  const page = async (c: string | null) => {
    try {
      const r = await api<{ businesses: Business[]; nextCursor: string | null }>(`/v1/businesses?limit=30${query ? '&q=' + encodeURIComponent(query) : ''}${c ? '&cursor=' + encodeURIComponent(c) : ''}`);
      if (!c && !query) { cacheSet('directory', r.businesses); setOffline(false); }
      return { rows: r.businesses, next: r.nextCursor };
    } catch (e) {
      const saved = !c && !query && e instanceof ApiError && e.status === 0 ? await cacheGet<Business[]>('directory') : null;
      if (saved) { setOffline(true); return { rows: saved, next: null }; }
      throw e;
    }
  };
  const { rows: data, error, loading, reload, hasMore, loadMore, loadingMore } = usePaged<Business, string>(page, [query]);
  return (
    <Screen testID="discover" refreshing={loading} onRefresh={reload}>
      <H1>{t.discoverTitle}</H1>
      <Row>
        <Button small kind="dark" title={t.srEyebrow} onPress={() => router.push('/search')} testID="discover-search" />
        <Button small kind="dark" title={t.events} onPress={() => router.push('/events')} testID="discover-events" />
        <Button small kind="dark" title={t.spotlightHistory} onPress={() => router.push('/spotlight')} testID="discover-spotlight" />
        <Button small kind="dark" title={t.sbTitle} onPress={() => router.push('/scoreboard')} testID="discover-scoreboard" />
        <Button small kind="dark" title={t.pxTitle} onPress={() => router.push('/products')} testID="discover-products" />
        <Button small kind="dark" title={t.pubCmEyebrow} onPress={() => router.push('/communities')} testID="discover-communities" />
        <Button small kind="dark" title={t.pubBidEyebrow} onPress={() => router.push('/government-bids')} testID="discover-bids" />
        <Button small kind="dark" title={t.pubGrantEyebrow} onPress={() => router.push('/grant-opportunities')} testID="discover-grants" />
        <Button small kind="dark" title={t.discoverMedia} onPress={() => router.push('/media')} testID="discover-media" />
        <Button small kind="dark" title={t.discoverContact} onPress={() => router.push('/contact')} testID="discover-contact" />
        <Button small kind="dark" title={t.discoverAcademy} onPress={() => router.push('/academy')} testID="discover-academy" />
        <Button small kind="dark" title={t.discoverCommunity} onPress={() => router.push('/community')} testID="discover-community" />
        <Button small kind="dark" title={t.discoverAbout} onPress={() => router.push('/about')} testID="discover-about" />
      </Row>
      <H2>{t.directory}</H2>
      <Field label={t.searchMembers} value={q} onChangeText={setQ} testID="directory-search" autoCorrect={false} returnKeyType="search" />
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data && !data.length ? <P muted>{t.noMembers}</P> : null}
      {data?.map(b => <ListItem key={b.id} testID="directory-row" title={b.name + (b.verified ? ` · ${t.verified}` : '')} subtitle={[b.city, b.summary].filter(Boolean).join(' · ')} onPress={() => router.push(`/m/${b.slug}`)} />)}
      {hasMore ? <Button testID="directory-more" kind="line" title={t.loadMore} busy={loadingMore} onPress={loadMore} /> : null}
    <SponsoredSlot slot="directory_footer" />
      </Screen>
  );
}
