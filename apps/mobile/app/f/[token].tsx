import React, { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Screen, H1, P, Eyebrow, Card, Button, Field, LoadState, Notice, Chip } from '../../src/components/ui';
import { api, ApiError } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { errorText } from '../../src/lib/errors';

// A member business's public lead form (website /f/<token>, /v1/crm-public/forms/<token>). Anyone can fill it in without signing in;
// the answers become a contact in that business's CRM.
type Form = { name: string; kind: string; business: string; fields: { key: string; label: string; type: string; required: boolean; options?: string[] }[]; consentText: string | null };
const OK = /^[A-Za-z0-9_-]{16,40}$/;
class LocalProblem extends Error {}

export default function PublicForm() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { t } = useI18n();
  const valid = typeof token === 'string' && OK.test(token);
  const f = useLoad(() => valid ? api<Form>(`/v1/crm-public/forms/${token}`, { auth: false }) : Promise.reject(new ApiError(404, 'not_found', '')), [token]);
  const [ans, setAns] = useState<Record<string, string | boolean>>({});
  const [consent, setConsent] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const gone = f.error instanceof ApiError && f.error.status === 404;
  const send = async () => {
    const form = f.data!; setErr(null); setBusy(true);
    try {
      for (const x of form.fields) if (x.required && (ans[x.key] == null || ans[x.key] === '' || ans[x.key] === false)) throw new LocalProblem(t.lqRequired.replace('{label}', x.label));
      if (!consent) throw new LocalProblem(t.lqConsentNeeded);
      const answers: Record<string, string | boolean> = {};
      for (const [k, v] of Object.entries(ans)) answers[k] = typeof v === 'string' ? v.trim() : v;
      await api(`/v1/crm-public/forms/${token}`, { auth: false, body: { answers, consent: true } });
      setSent(true);
    } catch (e) { setErr(e instanceof LocalProblem ? e.message : errorText(e, t)); } finally { setBusy(false); }
  };
  return (
    <Screen testID="public-form" edges={['bottom']}>
      {gone || !valid ? <>
        <Eyebrow>THE NET</Eyebrow><H1>{t.lqGone}</H1><P testID="pf-gone">{t.lqGoneNote}</P>
      </> : <>
        <LoadState loading={f.loading} error={f.error} onRetry={f.reload} hasData={!!f.data} />
        {f.data ? <>
          <Eyebrow>{f.data.business}</Eyebrow>
          <H1>{f.data.name}</H1>
          {sent ? <Card testID="pf-sent"><P style={{ fontWeight: '700' }}>{t.lqThanks}</P><P>{t.lqThanksNote.replace('{business}', f.data.business)}</P></Card> : <Card>
            {err ? <Notice tone="error" testID="pf-error">{err}</Notice> : null}
            {f.data.fields.map(x => x.type === 'checkbox' ? (
              <P key={x.key} testID={`pf-${x.key}`} accessibilityRole="checkbox" accessibilityState={{ checked: !!ans[x.key] }} aria-checked={!!ans[x.key]}
                onPress={() => setAns(a => ({ ...a, [x.key]: !a[x.key] }))}>{ans[x.key] ? '☑' : '☐'} {x.label}</P>
            ) : x.type === 'select' ? (
              <View key={x.key} style={{ marginBottom: 12 }}>
                <P muted style={{ fontSize: 13 }}>{`${x.label}${x.required ? '' : ` ${t.lqOptional}`}`}</P>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {(x.options ?? []).map(o => <Chip key={o} label={o} active={ans[x.key] === o} onPress={() => setAns(a => ({ ...a, [x.key]: o }))} testID={`pf-${x.key}-opt`} />)}
                </View>
              </View>
            ) : (
              <Field key={x.key} label={`${x.label}${x.required ? '' : ` ${t.lqOptional}`}`} value={String(ans[x.key] ?? '')} onChangeText={v => setAns(a => ({ ...a, [x.key]: v }))}
                multiline={x.type === 'textarea'} maxLength={2000} testID={`pf-${x.key}`}
                {...(x.type === 'email' ? { keyboardType: 'email-address' as const, autoCapitalize: 'none' as const } : x.type === 'phone' ? { keyboardType: 'phone-pad' as const } : x.type === 'date' ? { placeholder: 'YYYY-MM-DD' } : {})} />
            ))}
            <P testID="pf-consent" accessibilityRole="checkbox" accessibilityState={{ checked: consent }} aria-checked={consent} onPress={() => setConsent(c => !c)}>
              {consent ? '☑' : '☐'} {f.data.consentText ?? t.lqConsentDefault.replace('{business}', f.data.business)}</P>
            <Button title={t.lqSend} busy={busy} onPress={send} testID="pf-send" />
          </Card>}
        </> : null}
      </>}
    </Screen>
  );
}
