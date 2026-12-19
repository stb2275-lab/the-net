import React, { useState } from 'react';
import { Linking } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Screen, H1, P, Eyebrow, Card, Button, Field, LoadState, Notice } from '../../src/components/ui';
import { api, url } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';

type View = { business: string; slug?: string | null; city: string | null; region: string | null; services: string | null; personName: string | null; personTitle: string | null; phone: string | null; email: string | null; address: string | null; website: string | null };

// Opens a member's digital business card from a scanned QR code or a thenetdfw.com/c/ link.
// What shows is decided by the API for this viewer (guest, member, or after an exchange).
export default function CardScan() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { t } = useI18n();
  const { me, business } = useSession();
  const [metAt, setMetAt] = useState('');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const q = business ? `?viewerBiz=${business.id}` : '';
  const { data, error, loading, reload } = useLoad(() => api<{ card: View }>(`/v1/cards/scan/${encodeURIComponent(token)}${q}`).then(r => r.card), [token, business?.id]);
  const exchange = async () => {
    setMsg(null);
    try { await api(`/v1/cards/scan/${encodeURIComponent(token)}/exchange`, { body: { businessId: business!.id, metAt: metAt.trim() || undefined } }); setMsg({ tone: 'ok', text: t.exchanged }); reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  return (
    <Screen testID="card-view" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
      {data ? <>
        <Eyebrow>{t.businessCard}</Eyebrow>
        <H1>{data.business}</H1>
        <Card>
          {data.personName ? <P style={{ fontWeight: '700' }}>{data.personName}{data.personTitle ? ` · ${data.personTitle}` : ''}</P> : null}
          {data.city || data.region ? <P muted>{[data.city, data.region].filter(Boolean).join(', ')}</P> : null}
          {data.services ? <P>{data.services}</P> : null}
          {data.phone ? <P onPress={() => Linking.openURL('tel:' + data.phone)}>{data.phone}</P> : null}
          {data.email ? <P onPress={() => Linking.openURL('mailto:' + data.email)}>{data.email}</P> : null}
          {data.address ? <P>{data.address}</P> : null}
          {/* Website RR-181: the website shows as text only; THE NET does not link visitors away to it. */}
          {data.website ? <P muted testID="card-website">{data.website}</P> : null}
        </Card>
        <Button kind="line" title={t.saveContact} onPress={() => Linking.openURL(url(`/v1/cards/scan/${encodeURIComponent(token)}/vcard${q}`))} />
        {msg ? <Notice tone={msg.tone} testID="exchange-result">{msg.text}</Notice> : null}
        {me && business ? <>
          <Field label={t.metAt} value={metAt} onChangeText={setMetAt} testID="met-at" />
          <Button testID="exchange" title={t.exchangeContacts} onPress={exchange} />
        </> : null}
      </> : null}
    </Screen>
  );
}
