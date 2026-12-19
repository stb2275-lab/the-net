import React, { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { Screen, H1, H2, P, Field, ListItem, LoadState, Button, Row, Chip } from '../../src/components/ui';
import { useLoad } from '../../src/lib/useLoad';
import { api, ApiError } from '../../src/lib/api';
import { cacheGet, cacheSet } from '../../src/lib/storage';
import { usePaged } from '../../src/lib/usePaged';
import { useI18n } from '../../src/lib/i18n';
import type { Business } from '../../src/lib/types';
import { SponsoredSlot } from '../../src/components/sponsored';
import { JoinTeaser } from '../../src/components/jointeaser';
import { useSession } from '../../src/lib/session';
import { fullAccess, PREVIEW } from '../../src/lib/viewer';

export default function DiscoverTab() {
  const { t, locale } = useI18n();
  const { me } = useSession();
  const full = fullAccess(me);
  // Website RR-160 (LP-0022): inside one industry, the members who gave the most shares this Central month come first (sort=shares).
  const [ind, setInd] = useState('');
  const inds = useLoad(() => api<{ industries: { id: number; name: string; parentId: number | null }[] }>(`/v1/industries?locale=${locale}`, { auth: false }).then(r => r.industries.filter(x => !x.parentId)), [locale], `industries-${locale}`);
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => { const h = setTimeout(() => setQuery(q.trim()), 350); return () => clearTimeout(h); }, [q]);
  const [offline, setOffline] = useState(false);
  // Website RR-198: the API itself caps the directory for a caller without a paid membership and says whether more exist.
  const [previewMore, setPreviewMore] = useState(false);
  // The first page of the full directory is kept on the phone for offline use.
  const page = async (c: string | null) => {
    try {
      const r = await api<{ businesses: (Business & { sharesGiven?: number })[]; nextCursor: string | null; preview?: { limit: number; more: boolean } }>(`/v1/businesses?limit=30${query ? '&q=' + encodeURIComponent(query) : ''}${ind ? `&industryId=${ind}&sort=shares` : ''}${c ? '&cursor=' + encodeURIComponent(c) : ''}`);
      if (!c) setPreviewMore(!!r.preview?.more);
      if (!c && !query && !ind) { cacheSet('directory', r.businesses); setOffline(false); }
      return { rows: r.businesses, next: r.nextCursor };
    } catch (e) {
      const saved = !c && !query && !ind && e instanceof ApiError && e.status === 0 ? await cacheGet<Business[]>('directory') : null;
      if (saved) { setOffline(true); return { rows: saved, next: null }; }
      throw e;
    }
  };
  const { rows: data, error, loading, reload, hasMore, loadMore, loadingMore } = usePaged<Business & { sharesGiven?: number }, string>(page, [query, ind, me?.user.id]);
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
        <Button small kind="dark" title={t.discoverIncubator} onPress={() => router.push('/incubator')} testID="discover-incubator" />
        <Button small kind="dark" title={t.discoverWorkforce} onPress={() => router.push('/workforce')} testID="discover-workforce" />
        <Button small kind="dark" title={t.discoverSponsors} onPress={() => router.push('/sponsors')} testID="discover-sponsors" />
        <Button small kind="dark" title={t.discoverCommunity} onPress={() => router.push('/community')} testID="discover-community" />
        <Button small kind="dark" title={t.discoverAbout} onPress={() => router.push('/about')} testID="discover-about" />
      </Row>
      <H2>{t.directory}</H2>
      <Field label={t.searchMembers} value={q} onChangeText={setQ} testID="directory-search" autoCorrect={false} returnKeyType="search" />
      <Row style={{ marginBottom: 8 }}>
        <Chip label={t.srAllIndustries} active={!ind} onPress={() => setInd('')} testID="dir-ind-all" />
        {inds.data?.map(i => <Chip key={i.id} label={i.name} active={ind === String(i.id)} onPress={() => setInd(String(i.id))} testID={`dir-ind-${i.id}`} />)}
      </Row>
      {ind ? <P style={{ fontSize: 13 }} testID="share-sort-note">{t.dirShareNote}</P> : null}
      {ind ? <Button small kind="line" title={t.sbLeaders} onPress={() => router.push('/scoreboard')} testID="share-sort-scoreboard" /> : null}
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data && !data.length ? <P muted>{t.noMembers}</P> : null}
      {data?.slice(0, full ? undefined : PREVIEW.members).map(b => <ListItem key={b.id} testID="directory-row" title={b.name + (b.verified ? ` · ${t.verified}` : '')} subtitle={[ind && b.sharesGiven ? (b.sharesGiven === 1 ? t.dirSharesOne : t.dirSharesMany.replace('{n}', String(b.sharesGiven))) : null, b.city, b.summary].filter(Boolean).join(' · ')} onPress={() => router.push(`/m/${b.slug}`)} />)}
      {!full && data && (data.length > PREVIEW.members || hasMore || previewMore) ? <JoinTeaser title={t.jtMembersTitle} body={t.jtMembersBody} /> : null}
      {full && hasMore ? <Button testID="directory-more" kind="line" title={t.loadMore} busy={loadingMore} onPress={loadMore} /> : null}
      {ind ? null : <P muted style={{ fontSize: 13, marginTop: 12 }} testID="share-sort-hint">{t.dirPickIndustry}</P>}
    <SponsoredSlot slot="directory_footer" />
      </Screen>
  );
}
