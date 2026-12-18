import React from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, P, Row, Chip, LoadState } from '../../../src/components/ui';
import { ListingCard, type PublicListing } from '../../../src/components/listings';
import { api } from '../../../src/lib/api';
import { useLoad } from '../../../src/lib/useLoad';
import { useI18n } from '../../../src/lib/i18n';
import { useSession } from '../../../src/lib/session';

type L = PublicListing & { businessId: string; businessName: string | null; businessSlug: string | null };

// The website's "Ask about this" link (/exchange/ask/<listing>) opens one product or service here. Signed out, its card
// holds the visitor question form; signed in, the member inquiry form, both the same as on Products and Services.
export default function ListingAsk() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useI18n();
  const { me } = useSession();
  const { data, error, loading, reload } = useLoad(() => api<{ listing: L }>(`/v1/listings/${id}`, { auth: false }).then(r => r.listing), [id, me?.user.id]);
  return (
    <Screen testID="listing-ask" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
      {data ? <>
        {data.businessName ? <P muted testID="listing-ask-business">{t.xaFrom.replace('{name}', data.businessName)}</P> : null}
        <ListingCard l={data} own={!!me?.businesses.some(x => x.id === data.businessId)} />
        <Row>
          {data.businessSlug ? <Chip label={t.xaAbout.replace('{name}', data.businessName ?? '')} onPress={() => router.push(`/m/${data.businessSlug}`)} testID="listing-ask-member" /> : null}
          <Chip label={t.likeThis} onPress={() => router.push({ pathname: '/like-this', params: { kind: 'listing', id: data.id } })} testID="listing-ask-like" />
          <Chip label={t.pxTitle} onPress={() => router.push('/products')} testID="listing-ask-all" />
        </Row>
      </> : null}
    </Screen>
  );
}
