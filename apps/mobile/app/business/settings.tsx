import React, { useEffect, useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Screen, H2, P, Chip, Row, Button, Notice, ListItem, Divider, Field, Card } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { biometricAvailable, biometricEnabled, setBiometric } from '../../src/lib/biometric';
import { enablePush, disablePush, pushState, type PushState } from '../../src/lib/push';
import { errorText } from '../../src/lib/errors';
import { dateTime, day } from '../../src/lib/format';
import { APP_VERSION } from '../../src/lib/config';
import { color } from '../../src/theme';
import { MembershipCard } from '../../src/components/membership';
import { MembershipMore } from '../../src/components/membershipchange';
import { EndedExport } from '../../src/components/endedexport';
import { AiPermission } from '../../src/components/aipermission';

type Del = { request: { id: string; status: 'requested' | 'cancelled' | 'completed'; requestedAt: string } | null; soleOwnerOf: { id: string; name: string }[] };
type Sess = { id: string; client: string; userAgent: string | null; lastSeenAt: string | null; current: boolean };

export default function Settings() {
  const { t, locale, setLocale } = useI18n();
  const { me, signOut, business } = useSession();
  const [bioAvail, setBioAvail] = useState(false);
  const [bio, setBio] = useState(false);
  const [push, setPush] = useState<PushState>('off');
  const [sessions, setSessions] = useState<Sess[] | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [del, setDel] = useState<Del | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  const loadDeletion = () => me && api<Del>('/v1/auth/me/deletion-request').then(setDel).catch(() => setDel(null));
  const [blocks, setBlocks] = useState<{ userId: string; name: string; blockedAt: string }[] | null>(null);
  const loadBlocks = () => me && api<{ blocks: { userId: string; name: string; blockedAt: string }[] }>('/v1/social/blocks').then(r => setBlocks(r.blocks)).catch(() => setBlocks(null));
  const unblock = async (id: string) => { await api('/v1/social/block', { body: { userId: id, block: false } }).catch(e => setMsg({ tone: 'error', text: errorText(e, t) })); loadBlocks(); };
  type Prefs = { follows: { targetType: 'user' | 'business'; targetId: string; name: string; slug: string | null; followedAt: string }[]; mutes: { targetType: 'user' | 'business' | 'hashtag'; targetKey: string; name: string }[] };
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const loadPrefs = () => me && api<Prefs>('/v1/social/preferences').then(setPrefs).catch(() => setPrefs(null));
  const undo = async (path: string, body: object) => { setMsg(null); await api(path, { body }).catch(e => setMsg({ tone: 'error', text: errorText(e, t) })); loadPrefs(); };
  const kind = (k: string) => (k === 'user' ? t.kindMember : k === 'business' ? t.kindBusiness : t.kindHashtag);
  const loadSessions = () => me && api<{ sessions: Sess[] }>('/v1/auth/sessions').then(r => setSessions(r.sessions)).catch(() => setSessions(null));
  useEffect(() => { biometricAvailable().then(setBioAvail); biometricEnabled().then(setBio); pushState().then(setPush); loadSessions(); loadDeletion(); loadBlocks(); loadPrefs(); }, [me?.user.id]);
  const changeLocale = async (l: 'en' | 'es') => { setLocale(l); if (me) await api('/v1/auth/me', { method: 'PATCH', body: { locale: l } }).catch(() => null); };
  // Account deletion request (Prompt 16 and the app store rule): the office completes it; until then the member can cancel.
  const deletion = async () => {
    setMsg(null);
    try {
      await api('/v1/auth/me/deletion-request', { body: { confirm: true, reason: reason.trim() || undefined } });
      setMsg({ tone: 'ok', text: t.deleteRequested }); setConfirming(false); setReason('');
      loadDeletion(); loadSessions();
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const cancelDeletion = async () => {
    setMsg(null);
    try { await api('/v1/auth/me/deletion-request/cancel', { method: 'POST' }); setMsg({ tone: 'ok', text: t.deleteCancelled }); loadDeletion(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const open = del?.request?.status === 'requested';
  const [mv, setMv] = useState(0);
  return (
    <Screen testID="settings" edges={['bottom']}>
      {business ? <MembershipCard key={`${business.id}-${mv}`} biz={business.id} name={business.name} /> : null}
      {business ? <MembershipMore key={`more-${business.id}`} biz={business.id} role={business.role} onChanged={() => setMv(mv + 1)} /> : null}
      <EndedExport />
      {me ? <Card testID="account-card">
        <H2>{t.accTitle}</H2>
        <P style={{ fontWeight: '700' }} testID="account-name">{me.user.displayName}</P>
        <P muted style={{ fontSize: 13 }} testID="account-email">{me.user.email}</P>
        <P style={{ fontSize: 14 }} testID="account-businesses">{`${t.accBusinesses}: ${me.businesses.length ? me.businesses.map(b => `${b.name} (${(t as unknown as Record<string, string>)[`tmRole_${b.role}`] ?? b.role})`).join(', ') : t.accNone}`}</P>
        <P style={{ fontSize: 14 }} testID="account-mfa">{`${t.accMfa}: ${me.user.mfaEnabled ? t.accOn : t.accOff}. ${t.accMfaNote}`}</P>
        <P style={{ fontSize: 14 }} testID="account-email-state">{`${t.accEmail}: ${me.user.emailVerified ? t.accConfirmed : t.accNotConfirmed}`}</P>
        <P muted style={{ fontSize: 13 }}>{t.accProfileNote}</P>
        <Button small kind="line" title={t.accOpenProfile} onPress={() => router.push('/business/profile')} testID="account-profile" />
      </Card> : null}
      {me ? <AiPermission /> : null}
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
        <ListItem testID="open-notif-settings" title={t.notifSettings} onPress={() => router.push('/business/notification-settings')} />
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
        <H2>{t.prefFollowing}</H2>
        {prefs && !prefs.follows.length ? <P muted testID="following-empty">{t.noFollowing}</P> : null}
        {prefs?.follows.map(f => <ListItem key={f.targetType + f.targetId} testID="following-row" title={f.name} subtitle={`${kind(f.targetType)} · ${t.followedOn} ${day(f.followedAt, locale)}`}
          onPress={f.slug ? () => router.push(`/m/${f.slug}`) : undefined}
          right={<P muted onPress={() => undo('/v1/social/follow', { targetType: f.targetType, targetId: f.targetId, follow: false })} testID="unfollow">{t.unfollow}</P>} />)}
        <Divider />
        <H2>{t.prefMuted}</H2>
        {prefs && !prefs.mutes.length ? <P muted testID="muted-empty">{t.noMuted}</P> : null}
        {prefs?.mutes.map(m => <ListItem key={m.targetType + m.targetKey} testID="muted-row" title={m.name} subtitle={kind(m.targetType)}
          right={<P muted onPress={() => undo('/v1/social/mute', { targetType: m.targetType, targetKey: m.targetKey, mute: false })} testID="unmute">{t.unmute}</P>} />)}
        <Divider />
        <H2>{t.blockedMembers}</H2>
        {blocks && !blocks.length ? <P muted testID="blocks-empty">{t.noBlocked}</P> : null}
        {blocks?.map(b => <ListItem key={b.userId} testID="blocked-row" title={b.name} subtitle={`${t.blockedOn} ${day(b.blockedAt, locale)}`}
          right={<P muted onPress={() => unblock(b.userId)} testID="unblock">{t.unblock}</P>} />)}
        <Divider />
        <H2>{t.privacy}</H2>
        <ListItem testID="settings-privacy-requests" title={t.prTitle} onPress={() => router.push('/business/privacy')} />
        <P muted style={{ fontSize: 13 }}>{t.deleteAccountInfo}</P>
        {msg ? <Notice tone={msg.tone} testID="settings-result">{msg.text}</Notice> : null}
        {open ? <>
          <Notice testID="deletion-open">{t.deleteRequestedOn} {day(del!.request!.requestedAt, locale)}</Notice>
          <Button kind="line" title={t.deleteCancel} onPress={cancelDeletion} testID="delete-cancel" />
        </> : <>
          {del?.soleOwnerOf.length ? <Notice tone="error" testID="deletion-sole-owner">{t.deleteSoleOwner} {del.soleOwnerOf.map(b => b.name).join(', ')}</Notice> : null}
          {confirming ? <>
            <P>{t.deleteConfirmPrompt}</P>
            <Field label={t.deleteReason} value={reason} onChangeText={setReason} maxLength={1000} testID="delete-reason" />
            <Button kind="danger" title={t.deleteConfirm} onPress={deletion} testID="delete-confirm" />
            <Button kind="line" title={t.cancel} onPress={() => setConfirming(false)} />
          </> : <Button kind="danger" title={t.deleteAccount} onPress={() => setConfirming(true)} testID="delete-account" />}
        </>}
      </> : null}
      <P muted style={{ fontSize: 12, marginTop: 24, textAlign: 'center' }}>THE NET {APP_VERSION}</P>
    </Screen>
  );
}
