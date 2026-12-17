import React, { useState } from 'react';
import { router } from 'expo-router';
import { Screen, P, Chip, Row, ListItem, LoadState } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { day } from '../../src/lib/format';

type Ref = { id: string; number: string | number; party: 'referrer' | 'receiver'; stage: string; createdAt: string; from: { name: string; slug: string | null }; to: { name: string; slug: string | null }; prospectLabel: string | null; summary: string | null };

export default function Referrals() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const [box, setBox] = useState<'all' | 'sent' | 'received'>('all');
  const { data, error, loading, offline, reload } = useLoad(() => api<{ referrals: Ref[]; counts: { sent: number; received: number } }>(`/v1/referrals?businessId=${business!.id}&box=${box}`), [business?.id, box], `referrals-${business?.id}-${box}`);
  return (
    <Screen testID="referrals" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Row style={{ marginBottom: 12 }}>
        <Chip label={t.feedAll} active={box === 'all'} onPress={() => setBox('all')} />
        <Chip label={`${t.sent}${data ? ' ' + data.counts.sent : ''}`} active={box === 'sent'} onPress={() => setBox('sent')} />
        <Chip label={`${t.received}${data ? ' ' + data.counts.received : ''}`} active={box === 'received'} onPress={() => setBox('received')} />
      </Row>
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data && !data.referrals.length ? <P muted>{t.noReferrals}</P> : null}
      {data?.referrals.map(r => <ListItem key={r.id} testID="referral-row" title={`#${r.number} · ${r.party === 'referrer' ? r.to.name : r.from.name}`}
        subtitle={[`${t.stage}: ${r.stage.replace(/_/g, ' ')}`, r.prospectLabel, day(r.createdAt, locale)].filter(Boolean).join(' · ')}
        onPress={() => { const slug = r.party === 'referrer' ? r.to.slug : r.from.slug; if (slug) router.push(`/m/${slug}`); }} />)}
    </Screen>
  );
}
