import React, { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Screen, H1, P, Eyebrow, Field, Button, Notice, Chip, Row, LoadState } from '../../src/components/ui';
import { api, ApiError } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { errorText } from '../../src/lib/errors';

// Website RR-204: the page a business's customer opens from a testimonial request link (one use, 30 days), in the website's words.
// It needs no account. THE NET reviews every testimonial before it shows on the business's page.
type R = { business: string; state: 'open' | 'used' | 'expired'; expiresAt: string; relationships: string[] };
const TOKEN = /^[A-Za-z0-9_-]{24,64}$/;

export default function TestimonialRequest() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const good = !!token && TOKEN.test(token);
  const { data, error, loading, reload } = useLoad(() => good ? api<R>(`/v1/testimonial-requests/${token}`, { auth: false }).catch(e => { if (e instanceof ApiError && e.status === 404) return null; throw e; }) : Promise.resolve(null), [token]);
  const [f, setF] = useState({ giverName: '', relationship: '', materialConnection: '', body: '' });
  const [consent, setConsent] = useState(false);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const send = async () => {
    setBusy(true); setErr(null);
    try {
      await api(`/v1/testimonial-requests/${token}`, { auth: false, body: { giverName: f.giverName.trim(), relationship: f.relationship, ...(f.materialConnection.trim() ? { materialConnection: f.materialConnection.trim() } : {}), body: f.body.trim(), consent: true } });
      setSent(true);
    } catch (e) { setErr(errorText(e, t)); } finally { setBusy(false); }
  };
  if (loading || error) return <Screen testID="testimonial"><LoadState loading={loading} error={error} onRetry={reload} hasData={false} /></Screen>;
  if (!data) return <Screen testID="testimonial"><Eyebrow>THE NET</Eyebrow><H1>{t.tqNotAvailable}</H1><P muted testID="tq-unavailable">{t.tqNotAvailableLede}</P></Screen>;
  const b = data.business;
  if (sent || data.state === 'used') return <Screen testID="testimonial"><Eyebrow>{b}</Eyebrow><H1>{t.tqThanks}</H1><P muted testID="tq-thanks">{t.tqThanksLede.replace('{business}', b)}</P></Screen>;
  if (data.state === 'expired') return <Screen testID="testimonial"><Eyebrow>{b}</Eyebrow><H1>{t.tqExpired}</H1><P muted testID="tq-expired">{t.tqExpiredLede.replace('{business}', b)}</P></Screen>;
  const ready = f.giverName.trim() && f.relationship && f.body.trim().length >= 10 && consent;
  return (
    <Screen testID="testimonial" edges={['bottom']}>
      <Eyebrow>{b}</Eyebrow>
      <H1>{t.tqHead.replace('{business}', b)}</H1>
      <P muted>{t.tqLede}</P>
      {err ? <Notice tone="error" testID="tq-error">{err}</Notice> : null}
      <Field label={t.tqName} value={f.giverName} onChangeText={v => setF({ ...f, giverName: v })} maxLength={120} placeholder={t.tqNameHint} testID="tq-name" />
      <P style={{ fontSize: 13, fontWeight: '700' }}>{t.tqHow}</P>
      <Row>{data.relationships.map(r => <Chip key={r} label={tx[`tqRel_${r}`] ?? r} active={f.relationship === r} onPress={() => setF({ ...f, relationship: r })} testID={`tq-rel-${r}`} />)}</Row>
      <Field label={t.tqConnection} value={f.materialConnection} onChangeText={v => setF({ ...f, materialConnection: v })} maxLength={300} testID="tq-connection" />
      <Field label={t.tqBody} value={f.body} onChangeText={v => setF({ ...f, body: v })} multiline maxLength={2000} testID="tq-body" />
      <P testID="tq-consent" accessibilityRole="checkbox" accessibilityState={{ checked: consent }} aria-checked={consent} onPress={() => setConsent(c => !c)} style={{ fontSize: 14 }}>{consent ? '☑' : '☐'} {t.tqConsent.split('{business}').join(b)}</P>
      <Button title={t.tqSendIt} busy={busy} disabled={!ready} onPress={send} testID="tq-submit" />
    </Screen>
  );
}
