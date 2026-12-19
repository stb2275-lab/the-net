import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Screen, H1, H2, P, Card, Eyebrow, LoadState } from '../../../src/components/ui';
import { api, ApiError } from '../../../src/lib/api';
import { useLoad } from '../../../src/lib/useLoad';
import { useI18n } from '../../../src/lib/i18n';
import { day } from '../../../src/lib/format';

// Website RR-188: anyone can check an incubator certificate number. Only the name, business, cohort and date show.
type Cert = { name: string; business: string | null; cohort: string; graduatedAt: string; code: string };
export default function Certificate() {
  const { t, locale } = useI18n();
  const { code } = useLocalSearchParams<{ code: string }>();
  const ok = /^[A-Za-z0-9]{10}$/.test(String(code ?? ''));
  const { data, error, loading, reload } = useLoad(async () => {
    if (!ok) return null;
    try { return await api<Cert>(`/v1/incubator/certificate/${code}`, { auth: false }); }
    catch (e) { if (e instanceof ApiError && e.status === 404) return null; throw e; }
  }, [code]);
  return (
    <Screen testID="incubator-cert-screen" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Eyebrow>{t.inCertEyebrow}</Eyebrow>
      <H1>{t.inCertTitle}</H1>
      <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
      {data ? <>
        <P muted>{t.inCertLede}</P>
        <Card testID="incubator-certificate">
          <P muted style={{ textAlign: 'center' }}>{t.inCertThis}</P>
          <H2>{data.name}</H2>
          {data.business ? <P muted style={{ textAlign: 'center' }}>{data.business}</P> : null}
          <P style={{ textAlign: 'center' }} testID="cert-done">{t.inCertDone.replace('{cohort}', data.cohort).replace('{date}', day(data.graduatedAt, locale))}</P>
          <P muted style={{ fontSize: 13, textAlign: 'center' }} testID="cert-code">{t.inCertCode.replace('{code}', data.code)}</P>
        </Card>
      </> : !loading && !error ? <P muted testID="cert-none">{t.inCertNone}</P> : null}
    </Screen>
  );
}
