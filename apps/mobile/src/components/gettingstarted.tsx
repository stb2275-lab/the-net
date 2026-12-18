import React from 'react';
import { View, Linking } from 'react-native';
import { router } from 'expo-router';
import { P, H2, Card, Row, Button } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { WEB_URL } from '../lib/config';

// The getting started checklist, the same as the website's portal Home (website RR-117, GET /v1/onboarding/checklist): eight steps worked out
// from the member's own records, shown until all eight are done. Each open step opens the phone screen for it; adding a logo or photo opens
// My Profile on the website, because the phone does not upload pictures yet.
type Step = { key: string; done: boolean };
const GO: Record<string, string> = { profile: '/business/profile', social: '/business/profile', post: '/compose', community: '/business/communities',
  event: '/events', contact: '/business/crm', invite: '/business/bring-three' };

export function GettingStarted({ biz }: { biz: string }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const r = useLoad(() => api<{ done: number; total: number; percent: number; steps: Step[] }>(`/v1/onboarding/checklist?businessId=${biz}`), [biz]);
  const d = r.data;
  if (!d || d.done >= d.total) return null;
  const open = (k: string) => (GO[k] ? router.push(GO[k] as never) : Linking.openURL(`${WEB_URL}/portal/profile`));
  return (
    <Card testID="getting-started">
      <H2>{t.gsTitle}</H2>
      <P style={{ fontWeight: '700' }} testID="gs-count">{t.gsCount.replace('{d}', String(d.done)).replace('{n}', String(d.total)).replace('{p}', String(d.percent))}</P>
      {d.steps.map(s => <View key={s.key} testID={`gs-${s.key}`} style={{ marginTop: 6 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <P style={{ flex: 1, fontSize: 14 }}>{tx[`gs_${s.key}`] ?? s.key}</P>
          {s.done ? <P style={{ fontSize: 13, fontWeight: '700' }} testID="gs-done">{t.gsDone}</P>
            : <Button small kind="line" title={t.gsDo} onPress={() => open(s.key)} testID="gs-do" />}
        </Row>
      </View>)}
    </Card>
  );
}
