import React from 'react';
import { View } from 'react-native';
import { Card, H2, P } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';

type Row = { disposition: string; reason: string; total: number };

// Website RR-216 (V30 0050): counts of this business's waiting messages and why each group is held. Owners and managers only; nothing
// is sent while THE NET has no email or text sending service connected.
export function MessageReadiness({ biz }: { biz: string }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { data } = useLoad(() => api<{ externalDeliveryEnabled: boolean; counts: Row[] }>(`/v1/crm/${biz}/marketing/delivery-readiness`).catch(() => null), [biz], `readiness-${biz}`);
  if (!data) return null;
  return (
    <Card testID="message-readiness">
      <H2>{t.mrTitle}</H2>
      <P muted style={{ fontSize: 13 }}>{t.mrLine}</P>
      {data.counts.length ? data.counts.map(x => <View key={x.disposition + x.reason} testID="readiness-row" style={{ marginTop: 8 }}>
        <P style={{ fontWeight: '700' }}>{`${tx[`mrSt_${x.disposition}`] ?? x.disposition.replace(/_/g, ' ')} · ${t.mrCount.replace('{n}', String(x.total))}`}</P>
        <P style={{ fontSize: 13 }} testID="readiness-why">{tx[`mrWhy_${x.reason}`] ?? x.reason.replace(/_/g, ' ')}</P>
      </View>) : <P style={{ fontSize: 13 }} testID="readiness-empty">{t.mrEmpty}</P>}
    </Card>
  );
}
