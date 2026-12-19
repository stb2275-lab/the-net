import React, { useState } from 'react';
import { H2, P, Card, Button, Field, Notice } from './ui';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';

/** Ask a member business a question from its story page, its Spotlight page or after a scan of its page QR code (website RR-86, POST /v1/pages/inquiries). It becomes a lead in the business's CRM.
 *  On a sponsor's page (website RR-91, POST /v1/pages/sponsor-inquiries) it becomes a sponsor lead, naming the sponsored placement (adId) the visitor came from. */
export function AskBusiness({ name, slug, featureId, qr, sponsor, adId }: { name: string; slug?: string; featureId?: string; qr?: boolean; sponsor?: boolean; adId?: string }) {
  const { t } = useI18n();
  const [f, setF] = useState({ name: '', email: '', message: '' });
  const [consent, setConsent] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ok = f.name.trim().length > 0 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim()) && f.message.trim().length >= 5 && consent;
  const send = async () => {
    setBusy(true); setErr(null);
    try {
      const who = { name: f.name.trim(), email: f.email.trim(), message: f.message.trim(), consent: true };
      if (sponsor) await api('/v1/pages/sponsor-inquiries', { body: { slug, ...(adId ? { adId } : {}), ...who } });
      else await api('/v1/pages/inquiries', { body: { ...(slug ? { slug } : { featureId }), via: qr ? 'qr' : 'page', ...who } });
      setSent(true);
    } catch (e) { setErr(errorText(e, t)); }
    finally { setBusy(false); }
  };
  if (sent) return <Notice tone="ok" testID="ask-sent">{t.askSent.replace('{name}', name)}</Notice>;
  return (
    <Card testID="ask-business">
      <H2>{t.askTitle.replace('{name}', name)}</H2>
      <Field label={t.gqName} value={f.name} onChangeText={v => setF({ ...f, name: v })} maxLength={120} autoComplete="name" testID="ask-name" />
      <Field label={t.gqEmail} value={f.email} onChangeText={v => setF({ ...f, email: v })} maxLength={254} autoCapitalize="none" keyboardType="email-address" autoComplete="email" testID="ask-email" />
      <Field label={t.gqQuestion} value={f.message} onChangeText={v => setF({ ...f, message: v })} multiline maxLength={2000} testID="ask-message" />
      <P testID="ask-consent" accessibilityRole="checkbox" accessibilityState={{ checked: consent }} aria-checked={consent} onPress={() => setConsent(c => !c)}>{consent ? '☑' : '☐'} {t.askConsent}</P>
      {err ? <Notice tone="error" testID="ask-error">{err}</Notice> : null}
      <Button title={t.gqSend} busy={busy} disabled={!ok} onPress={send} testID="ask-send" />
    </Card>
  );
}
