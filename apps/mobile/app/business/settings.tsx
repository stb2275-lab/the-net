import React, { useEffect, useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Screen, H2, P, Chip, Row, Button, Notice, ListItem, Divider } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { biometricAvailable, biometricEnabled, setBiometric } from '../../src/lib/biometric';
import { enablePush, disablePush, pushState, type PushState } from '../../src/lib/push';
import { errorText } from '../../src/lib/errors';
import { dateTime } from '../../src/lib/format';
import { APP_VERSION } from '../../src/lib/config';
import { color } from '../../src/theme';

type Sess = { id: string; client: string; userAgent: string | null; lastSeenAt: string | null; current: boolean };

export default function Settings() {
  const { t, locale, setLocale } = useI18n();
  const { me, signOut } = useSession();
  const [bioAvail, setBioAvail] = useState(false);
  const [bio, setBio] = useState(false);
  const [push, setPush] = useState<PushState>('off');
  const [sessions, setSessions] = useState<Sess[] | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const loadSessions = () => me && api<{ sessions: Sess[] }>('/v1/auth/sessions').then(r => setSessions(r.sessions)).catch(() => setSessions(null));
  useEffect(() => { biometricAvailable().then(setBioAvail); biometricEnabled().then(setBio); pushState().then(setPush); loadSessions(); }, [me?.user.id]);
  const changeLocale = async (l: 'en' | 'es') => { setLocale(l); if (me) await api('/v1/auth/me', { method: 'PATCH', body: { locale: l } }).catch(() => null); };
  const deletion = async () => {
    setMsg(null);
    try {
      await api('/v1/auth/me/deletion-request', { body: {} });
      setMsg({ tone: 'ok', text: t.deleteRequested });
      await signOut(); router.replace('/');
    } catch (e: any) {
      setMsg(e?.status === 404 ? { tone: 'info', text: t.deleteNotReady } : { tone: 'error', text: errorText(e, t) });
    }
  };
  return (
    <Screen testID="settings" edges={['bottom']}>
      <H2>{t.language}</H2>
      <Row style={{ marginBottom: 16 }}>
        <Chip testID="lang-en" label={t.english} active={locale === 'en'} onPress={() => changeLocale('en')} />
        <Chip testID="lang-es" label={t.spanish} active={locale === 'es'} onPress={() => changeLocale('es')} />
      </Row>
      {me ? <>
        <Divider />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 }}>
          <Text style={{ flex: 1, fontSize: 16, color: color.ink }}>{t.biometric}</Text>
          <Switch testID="biometric" disabled={!bioAvail} value={bio} trackColor={{ true: color.gold500 }} accessibilityLabel={t.biometric}
            onValueChange={async v => { if (await setBiometric(v, t.biometricPrompt)) setBio(v); }} />
        </View>
        {!bioAvail ? <P muted style={{ fontSize: 13 }}>{t.biometricUnavailable}</P> : null}
        <Divider />
        <H2>{t.pushNotifications}</H2>
        <P muted testID="push-state">{push === 'on' ? t.pushOn : push === 'unsupported' ? t.pushNeedsBuild : t.pushOff}</P>
        {push === 'off' || push === 'denied' ? <Button small kind="dark" title={t.turnOn} onPress={async () => setPush(await enablePush())} /> : null}
        {push === 'on' ? <Button small kind="line" title={t.cancel} onPress={async () => { await disablePush(); setPush('off'); }} /> : null}
        <Divider />
        <H2>{t.activeSessions}</H2>
        {sessions?.map(s => <ListItem key={s.id} title={`${s.client}${s.current ? ' · ' + t.thisDevice : ''}`} subtitle={[s.userAgent?.slice(0, 60), s.lastSeenAt ? dateTime(s.lastSeenAt, locale) : null].filter(Boolean).join(' · ')}
          right={s.current ? null : <P muted onPress={async () => { await api(`/v1/auth/sessions/${s.id}`, { method: 'DELETE' }).catch(() => null); loadSessions(); }}>{t.signOutDevice}</P>} />)}
        <Divider />
        <Button kind="dark" title={t.signOut} testID="sign-out" onPress={async () => { await disablePush(); await signOut(); router.replace('/'); }} />
        <Divider />
        <H2>{t.privacy}</H2>
        <P muted style={{ fontSize: 13 }}>{t.deleteAccountInfo}</P>
        {msg ? <Notice tone={msg.tone} testID="settings-result">{msg.text}</Notice> : null}
        <Button kind="danger" title={t.deleteAccount} onPress={deletion} testID="delete-account" />
      </> : null}
      <P muted style={{ fontSize: 12, marginTop: 24, textAlign: 'center' }}>THE NET {APP_VERSION}</P>
    </Screen>
  );
}
