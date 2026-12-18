import React, { useState } from 'react';
import { Platform } from 'react-native';
import { Card, P, Button, Notice } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';
import { day } from '../lib/format';

type Consent = { given: boolean; changedAt: string | null; provider: string; providerOn?: boolean; text: string };

// The member's permission for the AI assistants (website RR-57, /v1/agents/consent), the same card on an assistant's screen,
// the assistants list and Settings, as the website shows it on its Agents page and in Settings.
export function AiPermission({ onChange }: { onChange?: () => void }) {
  const { t, locale } = useI18n();
  const consent = useLoad(() => api<Consent>('/v1/agents/consent'), [], 'ai-consent');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const set = async (given: boolean) => {
    setBusy(true); setErr(null);
    try { await api('/v1/agents/consent', { method: 'PUT', body: { given, source: Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web' } }); consent.reload(); onChange?.(); }
    catch (e) { setErr(errorText(e, t)); } finally { setBusy(false); }
  };
  const c = consent.data;
  if (!c) return null;
  return <Card testID="ai-consent">
    <P style={{ fontWeight: '700' }}>{t.aiPermission}</P>
    <P testID="ai-consent-text" style={{ fontSize: 14 }}>{c.text}</P>
    <P muted testID="ai-consent-state" style={{ fontSize: 13 }}>{c.given && c.changedAt ? `${t.aiGivenOn} ${day(c.changedAt, locale)}.` : t.aiNotGiven}</P>
    {c.providerOn === false ? <P muted testID="ai-provider-off" style={{ fontSize: 13 }}>{t.aiProviderOff}</P> : null}
    {err ? <Notice tone="error" testID="ai-consent-error">{err}</Notice> : null}
    {c.given ? <Button small kind="line" testID="ai-consent-withdraw" title={t.aiWithdraw} busy={busy} onPress={() => set(false)} />
      : <Button small testID="ai-consent-give" title={t.aiGive} busy={busy} onPress={() => set(true)} />}
  </Card>;
}
