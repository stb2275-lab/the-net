import React, { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, P, Button, Notice } from '../src/components/ui';
import { useI18n } from '../src/lib/i18n';
import { useSession } from '../src/lib/session';
import { api, ApiError } from '../src/lib/api';
import { errorText } from '../src/lib/errors';

// The link in the confirmation email (/verify-email?token=) opens here, as on the website. The member presses
// the button, so a mail scanner that opens the link does not use it up.
export default function VerifyEmail() {
  const { t } = useI18n();
  const { me, refresh } = useSession();
  const { token: raw } = useLocalSearchParams<{ token?: string }>();
  const token = typeof raw === 'string' ? raw.slice(0, 100) : '';
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const confirm = async () => {
    setBusy(true); setErr(null);
    try {
      await api('/v1/auth/verify-email', { body: { token }, auth: false });
      setDone(true);
      if (me) await refresh();
    } catch (e) {
      setErr(e instanceof ApiError && e.code === 'token_invalid' ? t.pwExpired : errorText(e, t));
    } finally { setBusy(false); }
  };
  return (
    <Screen testID="verify-email" edges={['bottom']}>
      {done ? <>
        <Notice tone="ok" testID="verify-done">{t.veDone}</Notice>
        <Button kind="gold" title={t.veOpenHome} onPress={() => router.replace('/')} testID="verify-home" />
      </> : !/^[A-Za-z0-9_-]{20,100}$/.test(token) ? <P testID="verify-incomplete">{t.veIncomplete}</P> : <>
        {err ? <Notice tone="error" testID="verify-error">{err}</Notice> : null}
        <Button kind="gold" title={t.veConfirm} busy={busy} onPress={confirm} testID="verify-confirm" />
      </>}
    </Screen>
  );
}
