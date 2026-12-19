import React, { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, H1, P, Field, Button, Notice } from '../src/components/ui';
import { useI18n } from '../src/lib/i18n';
import { useSession } from '../src/lib/session';
import { api } from '../src/lib/api';
import { errorText } from '../src/lib/errors';

type Mode = 'signin' | 'register' | 'forgot' | 'mfa';

export default function SignIn() {
  const { t, locale } = useI18n();
  const { signIn, register, verifyMfa } = useSession();
  // /sign-in?mode=forgot opens the reset link form (from an expired reset link).
  const { mode: m0 } = useLocalSearchParams<{ mode?: string }>();
  const [mode, setMode] = useState<Mode>(m0 === 'forgot' ? 'forgot' : 'signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const done = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const go = (fn: () => Promise<void>) => async () => { setBusy(true); setErr(null); setOk(null); try { await fn(); } catch (e) { setErr(errorText(e, t)); } finally { setBusy(false); } };
  return (
    <Screen testID="sign-in" edges={['bottom']}>
      <H1>{mode === 'register' ? t.createAccount : mode === 'forgot' ? t.forgotPassword : mode === 'mfa' ? t.verify : t.signIn}</H1>
      {err ? <Notice tone="error" testID="sign-in-error">{err}</Notice> : null}
      {ok ? <Notice tone="ok">{ok}</Notice> : null}
      {mode === 'mfa' ? <>
        <P>{t.mfaPrompt}</P>
        <Field label={t.mfaCode} value={code} onChangeText={setCode} keyboardType="number-pad" autoComplete="one-time-code" testID="mfa-code" />
        <Button title={t.verify} busy={busy} onPress={go(async () => { await verifyMfa(code.trim()); done(); })} testID="mfa-submit" />
      </> : <>
        {mode === 'register' ? <Field label={t.yourName} value={name} onChangeText={setName} autoComplete="name" testID="register-name" /> : null}
        <Field label={t.email} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" textContentType="username" testID="sign-in-email" />
        {mode !== 'forgot' ? <Field label={t.password} value={password} onChangeText={setPassword} secureTextEntry autoComplete={mode === 'register' ? 'new-password' : 'current-password'} textContentType={mode === 'register' ? 'newPassword' : 'password'} testID="sign-in-password" /> : null}
        {mode === 'register' ? <P muted style={{ fontSize: 13 }}>{t.passwordRule}</P> : null}
        {mode === 'signin' ? <Button title={t.signIn} busy={busy} testID="sign-in-submit" onPress={go(async () => { const r = await signIn(email.trim(), password); if (r.mfaRequired) setMode('mfa'); else done(); })} /> : null}
        {mode === 'register' ? <Button title={t.createAccount} busy={busy} testID="register-submit" onPress={go(async () => { await register(email.trim(), password, name.trim(), locale); done(); })} /> : null}
        {mode === 'forgot' ? <Button title={t.sendResetLink} busy={busy} testID="forgot-submit" onPress={go(async () => { await api('/v1/auth/password/forgot', { body: { email: email.trim() }, auth: false }); setOk(t.resetSent); })} /> : null}
        {mode !== 'signin' ? <Button kind="line" title={t.haveAccount} onPress={() => setMode('signin')} /> : <>
          <Button kind="line" title={t.needAccount} onPress={() => setMode('register')} testID="to-register" />
          <Button kind="line" title={t.forgotPassword} onPress={() => setMode('forgot')} />
        </>}
      </>}
    </Screen>
  );
}
