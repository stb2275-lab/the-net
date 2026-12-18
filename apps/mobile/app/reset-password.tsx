import React, { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, P, Field, Button, Notice } from '../src/components/ui';
import { useI18n } from '../src/lib/i18n';
import { api, ApiError } from '../src/lib/api';
import { errorText } from '../src/lib/errors';

// The link in the password reset email (/reset-password?token=) opens here, as on the website.
// Saving a new password signs out every session of that account on the server, so the member signs in again after.
export default function ResetPassword() {
  const { t } = useI18n();
  const { token: raw } = useLocalSearchParams<{ token?: string }>();
  const token = typeof raw === 'string' ? raw.slice(0, 100) : '';
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      await api('/v1/auth/password/reset', { body: { token, password }, auth: false });
      setPassword(''); setDone(true);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : '';
      setErr(code === 'token_invalid' ? t.pwExpired : /^password_(too_short|too_long|contains_email)$/.test(code) ? t.passwordRule : errorText(e, t));
    } finally { setBusy(false); }
  };
  const askNew = <Button kind="line" title={t.pwAskNew} onPress={() => router.replace('/sign-in?mode=forgot')} testID="reset-ask-new" />;
  return (
    <Screen testID="reset-password" edges={['bottom']}>
      {done ? <>
        <Notice tone="ok" testID="reset-done">{t.pwDone}</Notice>
        <Button kind="gold" title={t.signIn} onPress={() => router.replace('/sign-in')} testID="reset-sign-in" />
      </> : !/^[A-Za-z0-9_-]{20,100}$/.test(token) ? <>
        <P testID="reset-incomplete">{t.pwIncomplete}</P>
        {askNew}
      </> : <>
        {err ? <Notice tone="error" testID="reset-error">{err}</Notice> : null}
        {err === t.pwExpired ? askNew : null}
        <Field label={t.pwNew} value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" textContentType="newPassword" testID="reset-password-field" />
        <P muted style={{ fontSize: 13 }}>{t.passwordRule}</P>
        <Button kind="gold" title={t.pwSave} busy={busy} disabled={!password} onPress={save} testID="reset-save" />
      </>}
    </Screen>
  );
}
