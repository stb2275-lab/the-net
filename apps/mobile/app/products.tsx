import React, { useState } from 'react';
import { router, Stack } from 'expo-router';
import { Screen, H1, P, Eyebrow, Field, Button, Row, Chip, LoadState, Card } from '../src/components/ui';
import { ListingCard, type PublicListing } from '../src/components/listings';
import { SponsoredSlot } from '../src/components/sponsored';
import { api } from '../src/lib/api';
import { useLoad } from '../src/lib/useLoad';
import { useI18n } from '../src/lib/i18n';
import { useSession } from '../src/lib/session';
import { JoinTeaser } from '../src/components/jointeaser';
import { fullAccess, PREVIEW } from '../src/lib/viewer';

type Row_ = PublicListing & { businessId: string; businessName: string | null; businessSlug: string | null };
const GROUPS = { all: '', products: 'physical,digital,subscription', services: 'service,consultation,custom_quote' } as const;
type Group = keyof typeof GROUPS;

// Website RR-124 (S25-0789, S25-0343): the public Products and Services page. Published products and services from member
// businesses in good standing, with search and a products or services choice, and the products page sponsored placement.
export default function Products() {
  const { t } = useI18n();
  const { me } = useSession();
  const [previewMore, setPreviewMore] = useState(false);
  const [q, setQ] = useState(''); const [term, setTerm] = useState(''); const [group, setGroup] = useState<Group>('all');
  const { data, error, loading, offline, reload } = useLoad(() => {
    const qs = new URLSearchParams({ limit: '60' });
    if (term) qs.set('q', term.slice(0, 120));
    if (GROUPS[group]) qs.set('kind', GROUPS[group]);
    // Website RR-198: asked signed in, so a paying member gets every listing; a visitor gets the API's preview and whether more exist.
    return api<{ listings: Row_[]; preview?: { more: boolean } }>(`/v1/listings?${qs}`).then(r => { setPreviewMore(!!r.preview?.more); return r.listings; });
  }, [term, group, me?.user.id]);
  const label: Record<Group, string> = { all: t.pxAll, products: t.pxProducts, services: t.pxServices };
  return (
    <Screen testID="products" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Stack.Screen options={{ title: t.pxTitle }} />
      <Eyebrow>{t.pxEyebrow}</Eyebrow>
      <H1>{t.pxTitle}</H1>
      <P muted>{t.pxLede}</P>
      <Field label={t.pxSearch} value={q} onChangeText={setQ} testID="pr-search" returnKeyType="search" onSubmitEditing={() => setTerm(q.trim())} />
      <Button small kind="dark" title={t.search} onPress={() => setTerm(q.trim())} testID="pr-search-go" />
      <Row style={{ marginVertical: 10 }}>{(Object.keys(GROUPS) as Group[]).map(g => <Chip key={g} label={label[g]} active={group === g} onPress={() => setGroup(g)} testID={`pr-group-${g}`} />)}</Row>
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data && !data.length ? <Card testID="pr-empty"><P>{term ? t.pxNoMatch : t.pxNone}</P><P muted>{t.pxNoneNote}</P></Card> : null}
      {data?.slice(0, fullAccess(me) ? undefined : PREVIEW.listings).map(l => <React.Fragment key={l.id}>
        <ListingCard l={l} own={!!me?.businesses.some(x => x.id === l.businessId)} />
        <Row style={{ marginTop: -6, marginBottom: 12 }}>
          {l.businessSlug ? <Chip label={l.businessName ?? ''} onPress={() => router.push(`/m/${l.businessSlug}`)} testID="pr-business" /> : null}
          <Chip label={t.likeThis} onPress={() => router.push({ pathname: '/like-this', params: { kind: 'listing', id: l.id } })} testID="pr-like" />
        </Row>
      </React.Fragment>)}
      {!fullAccess(me) && data && (data.length > PREVIEW.listings || previewMore) ? <JoinTeaser title={t.jtListingsTitle} body={t.jtListingsBody} /> : null}
      <SponsoredSlot slot="products" />
    </Screen>
  );
}
