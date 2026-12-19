import React from 'react';
import { Text } from 'react-native';
import { router } from 'expo-router';
import { Notice } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { day } from '../lib/format';

type N = { agreementId: string; tier: string; endsOn: string; daysLeft: number; text: string };

// Website RR-132 (S25-0631): the sponsor business's own renewal notices, inside the office's first notice window, when notices are on and
// the office tells sponsors. The office's renewal notice settings stay on the website with the other office work.
export function SponsorRenewalNotice({ biz }: { biz: string }) {
  const { t, locale } = useI18n();
  const { data } = useLoad(() => api<{ notices: N[] }>(`/v1/spotlight/sponsors/renewal-notices?businessId=${biz}`).then(r => r.notices).catch(() => [] as N[]), [biz]);
  if (!data?.length) return null;
  return <>{data.map(n => <Notice key={n.agreementId} testID="sponsor-renewal-notice">
    {`${t.srnText.replace('{tier}', n.tier).replace('{date}', day(n.endsOn, locale))} ${n.daysLeft === 0 ? t.srnLastDay : n.daysLeft === 1 ? t.srnOneLeft : t.srnLeft.replace('{n}', String(n.daysLeft))} `}
    <Text accessibilityRole="link" style={{ textDecorationLine: 'underline', fontWeight: '700' }} onPress={() => router.push('/business/sponsorship')} testID="sponsor-renewal-open">{t.sxTitle}</Text>
  </Notice>)}</>;
}
