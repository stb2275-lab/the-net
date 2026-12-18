import React from 'react';
import { View } from 'react-native';
import { P } from './ui';
import { useI18n } from '../lib/i18n';

// Website RR-166 (feature self-explanation audit, part F): a screen's purpose line and up to four numbered steps under it,
// in the website's words. pi_<key> is the purpose line and piSteps_<key> the steps, one per line; either may be missing.
export function PageIntro({ k, purpose = true }: { k: string; purpose?: boolean }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const sub = purpose ? tx[`pi_${k}`] : undefined;
  const steps = (tx[`piSteps_${k}`] ?? '').split('\n').filter(Boolean);
  return (
    <View style={{ marginBottom: 10 }}>
      {sub ? <P muted style={{ fontSize: 13 }} testID="page-purpose">{sub}</P> : null}
      {steps.length ? <View testID="how-steps">{steps.map((s, i) => <P key={i} style={{ fontSize: 13 }} testID="how-step">{`${i + 1}. ${s}`}</P>)}</View> : null}
    </View>
  );
}
