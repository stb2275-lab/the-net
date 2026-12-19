import React, { useState } from 'react';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Screen, H1, H2, P, Eyebrow, Field, Button, Row, Chip, Card, ListItem, Notice, LoadState } from '../src/components/ui';
import { api } from '../src/lib/api';
import { useLoad } from '../src/lib/useLoad';
import { useI18n } from '../src/lib/i18n';
import { errorText } from '../src/lib/errors';
import { money, day } from '../src/lib/format';
import type { Business, Post } from '../src/lib/types';
import { useSession } from '../src/lib/session';
import { JoinTeaser } from '../src/components/jointeaser';
import { fullAccess, PREVIEW } from '../src/lib/viewer';

type L = { id: string; kind: string; name: string; category?: string | null; businessName: string | null; pricingMode: 'fixed' | 'range' | 'request'; priceCents: number | null; priceMinCents: number | null; priceMaxCents: number | null };
type Industry = { id: number; name: string; parentId: number | null };
const TAG = /^#[\p{L}\p{N}_]{1,59}$/u;

// Website RR-147 (S25-0204): one public search across member businesses (name, services, industry, location), published
// products and services, and public posts, on the same API routes as the website's /search. A word that starts with # searches posts by hashtag.
type PV = { limit: number; more: boolean };
export default function Search() {
  const { t, locale } = useI18n();
  const full = fullAccess(useSession().me);
  const params = useLocalSearchParams<{ q?: string; city?: string; industry?: string }>();
  const [form, setForm] = useState({ q: String(params.q ?? ''), city: String(params.city ?? '') });
  const [ind, setInd] = useState(params.industry && /^\d+$/.test(String(params.industry)) ? String(params.industry) : '');
  const [run, setRun] = useState({ q: form.q.trim().slice(0, 120), city: form.city.trim().slice(0, 80), ind });
  const inds = useLoad(() => api<{ industries: Industry[] }>(`/v1/industries?locale=${locale}`, { auth: false }).then(r => r.industries.filter(x => !x.parentId)), [locale], `industries-${locale}`);
  const tag = TAG.test(run.q) ? run.q.slice(1).toLowerCase() : '';
  const any = !!(run.q || run.city || run.ind);
  const { data, error, loading, reload } = useLoad(async () => {
    if (!any) return null;
    // Website RR-198: asked signed in; for a visitor the API caps each list and says whether more exist.
    const more: boolean[] = [];
    const bq = new URLSearchParams({ limit: '12' }); if (run.q && !tag) bq.set('q', run.q); if (run.city) bq.set('city', run.city); if (run.ind) bq.set('industryId', run.ind);
    const lq = new URLSearchParams({ limit: '12', q: run.q });
    const pq = new URLSearchParams({ limit: '10' }); if (tag) pq.set('hashtag', tag); else if (run.q) pq.set('q', run.q);
    const [biz, lis, posts] = await Promise.all([
      api<{ businesses: Business[]; preview?: PV }>(`/v1/businesses?${bq}`).then(r => { more.push(!!r.preview?.more); return r.businesses; }),
      run.q && !tag && !run.city && !run.ind ? api<{ listings: L[]; preview?: PV }>(`/v1/listings?${lq}`).then(r => { more.push(!!r.preview?.more); return r.listings; }) : Promise.resolve(null),
      run.q && !run.city && !run.ind ? api<{ posts: Post[]; preview?: PV }>(`/v1/social/feed?${pq}`).then(r => { more.push(!!r.preview?.more); return r.posts; }) : Promise.resolve(null),
    ]);
    return { biz, lis, posts, previewMore: more.some(Boolean) };
  }, [run.q, run.city, run.ind]);
  const go = (next?: Partial<typeof run>) => setRun({ q: form.q.trim().slice(0, 120), city: form.city.trim().slice(0, 80), ind, ...next });
  const price = (l: L) => l.pricingMode === 'fixed' && l.priceCents != null ? money(l.priceCents, locale)
    : l.pricingMode === 'range' && l.priceMinCents != null ? `${money(l.priceMinCents, locale)} ${t.calTo} ${money(l.priceMaxCents ?? l.priceMinCents, locale)}` : t.srOnRequest;
  const tags = data?.posts ? [...new Set(data.posts.flatMap(p => p.hashtags ?? []))].slice(0, 12) : [];
  return (
    <Screen testID="search" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Stack.Screen options={{ title: t.srTitle }} />
      <Eyebrow>{t.srEyebrow}</Eyebrow>
      <H1>{t.srTitle}</H1>
      <P muted>{t.srLede}</P>
      <Field label={t.srFor} value={form.q} onChangeText={v => setForm({ ...form, q: v })} placeholder={t.srForPh} autoCapitalize="none" returnKeyType="search" onSubmitEditing={() => go()} testID="sr-q" />
      <Field label={t.srCity} value={form.city} onChangeText={v => setForm({ ...form, city: v })} returnKeyType="search" onSubmitEditing={() => go()} testID="sr-city" />
      <P muted style={{ fontSize: 13 }}>{t.srIndustry}</P>
      <Row style={{ marginBottom: 8 }}>
        <Chip label={t.srAllIndustries} active={!ind} onPress={() => setInd('')} testID="sr-ind-all" />
        {inds.data?.map(i => <Chip key={i.id} label={i.name} active={ind === String(i.id)} onPress={() => setInd(String(i.id))} testID={`sr-ind-${i.id}`} />)}
      </Row>
      <Button kind="dark" title={t.search} onPress={() => go()} testID="sr-go" />
      {!any ? <P muted testID="sr-empty">{t.srStart}</P> : null}
      {(run.city || run.ind) && run.q ? <P muted style={{ fontSize: 13 }} testID="sr-scope">{t.srScope}</P> : null}
      {error ? <Notice tone="error">{errorText(error, t)}</Notice> : <LoadState loading={loading} error={null} onRetry={reload} hasData={!any || !!data} />}
      {data ? <>
        <Card testID="sr-businesses">
          <H2>{t.srBusinesses}</H2>
          {data.biz.length ? data.biz.slice(0, full ? undefined : PREVIEW.members).map(b => <ListItem key={b.id} testID="sr-business" title={b.name} subtitle={[[b.city, b.region].filter(Boolean).join(', '), b.summary ? String(b.summary).slice(0, 160) : ''].filter(Boolean).join(' · ')} onPress={() => router.push(`/m/${b.slug}`)} />)
            : <P muted testID="sr-no-business">{t.srNoBusiness}</P>}
        </Card>
        {data.lis ? <Card testID="sr-listings">
          <H2>{t.srListings}</H2>
          {data.lis.length ? data.lis.slice(0, full ? undefined : PREVIEW.listings).map(l => <ListItem key={l.id} testID="sr-listing" title={l.name} subtitle={`${l.kind === 'product' ? t.srProduct : t.srService}${l.category ? ` · ${l.category}` : ''}${l.businessName ? ` · ${l.businessName}` : ''} · ${price(l)}`} onPress={() => router.push(`/exchange/ask/${l.id}`)} />)
            : <P muted testID="sr-no-listing">{t.srNoListing}</P>}
        </Card> : null}
        {data.posts ? <Card testID="sr-posts">
          <H2>{tag ? t.srTagged.replace('{tag}', tag) : t.srPosts}</H2>
          {tags.length ? <Row>{tags.map(x => <Chip key={x} label={`#${x}`} onPress={() => { setForm({ q: `#${x}`, city: '' }); setInd(''); setRun({ q: `#${x}`, city: '', ind: '' }); }} testID="sr-tag" />)}</Row> : null}
          {data.posts.length ? data.posts.slice(0, full ? undefined : PREVIEW.posts).map(p => <ListItem key={p.id} testID="sr-post" title={`${p.business?.name ?? p.author.name} · ${p.publishedAt ? day(p.publishedAt, locale) : ''}`} subtitle={p.body.length > 400 ? `${p.body.slice(0, 400)}…` : p.body} onPress={() => router.push(`/social/p/${p.id}`)} />)
            : <P muted testID="sr-no-post">{t.srNoPost}</P>}
        </Card> : null}
        {!full && (data.previewMore || data.biz.length > PREVIEW.members || (data.lis?.length ?? 0) > PREVIEW.listings || (data.posts?.length ?? 0) > PREVIEW.posts) ? <JoinTeaser title={t.jtSearchTitle} body={t.jtSearchBody} /> : null}
      </> : null}
    </Screen>
  );
}
