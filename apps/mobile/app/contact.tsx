import React, { useState } from 'react';
import { Linking, View } from 'react-native';
import { router } from 'expo-router';
import { Screen, H1, H2, P, Card, Button, Field, Notice, Eyebrow, Row, Chip } from '../src/components/ui';
import { api } from '../src/lib/api';
import { useI18n } from '../src/lib/i18n';
import { useSession } from '../src/lib/session';
import { errorText } from '../src/lib/errors';
import { WEB_URL } from '../src/lib/config';

// Contact the membership office, the same form as the website's /contact (POST /v1/ecosystem/contact). Anyone can send it; the office
// replies to the email address given.
const TOPICS = ['membership', 'events', 'sponsorship', 'spotlight', 'media', 'support', 'other'] as const;
class LocalProblem extends Error {}

export default function Contact() {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { me, business } = useSession();
  const [f, setF] = useState({ name: me?.user.displayName ?? '', email: me?.user.email ?? '', phone: '', businessName: business?.name ?? '', topic: 'membership' as string, message: '' });
  const [consent, setConsent] = useState(false);
  const [sent, setSent] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const send = async () => {
    setErr(null); setBusy(true);
    try {
      if (f.name.trim().length < 2) throw new LocalProblem(t.ctName);
      if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) throw new LocalProblem(t.ctEmailNeeded);
      if (f.message.trim().length < 10) throw new LocalProblem(t.ctMessageNeeded);
      if (!consent) throw new LocalProblem(t.ctConsentNeeded);
      await api('/v1/ecosystem/contact', { auth: false, body: { name: f.name.trim(), email: f.email.trim(), topic: f.topic, message: f.message.trim(), consentReply: true,
        ...(f.phone.trim() ? { phone: f.phone.trim() } : {}), ...(f.businessName.trim() ? { businessName: f.businessName.trim() } : {}) } });
      setSent(true);
    } catch (e) { setErr(e instanceof LocalProblem ? e.message : errorText(e, t)); } finally { setBusy(false); }
  };
  const set = (k: keyof typeof f) => (v: string) => setF(x => ({ ...x, [k]: v }));
  return (
    <Screen testID="contact" edges={['bottom']}>
      <Eyebrow>{t.ctEyebrow}</Eyebrow>
      <H1>{t.ctTitle}</H1>
      <P muted>{t.ctLede}</P>
      {sent ? <Card testID="ct-done"><H2>{t.ctThanks}</H2><P>{t.ctThanksNote}</P></Card> : <Card testID="ct-form">
        {err ? <Notice tone="error" testID="ct-err">{err}</Notice> : null}
        <Field label={t.ctYourName} value={f.name} onChangeText={set('name')} maxLength={120} autoComplete="name" testID="ct-name" />
        <Field label={t.ctEmail} value={f.email} onChangeText={set('email')} maxLength={254} autoCapitalize="none" keyboardType="email-address" autoComplete="email" testID="ct-email" />
        <Field label={t.ctPhone} value={f.phone} onChangeText={set('phone')} maxLength={40} keyboardType="phone-pad" testID="ct-phone" />
        <Field label={t.ctBusiness} value={f.businessName} onChangeText={set('businessName')} maxLength={160} testID="ct-business" />
        <P style={{ fontSize: 14, fontWeight: '600' }}>{t.ctTopic}</P>
        <Row style={{ marginBottom: 8 }}>{TOPICS.map(k => <Chip key={k} label={tx[`ctTopic_${k}`]!} active={f.topic === k} onPress={() => setF(x => ({ ...x, topic: k }))} testID={`ct-topic-${k}`} />)}</Row>
        <Field label={t.ctMessage} value={f.message} onChangeText={set('message')} multiline maxLength={4000} testID="ct-message" />
        <View style={{ marginBottom: 8 }}><Chip label={t.ctConsent} active={consent} onPress={() => setConsent(x => !x)} testID="ct-consent" /></View>
        <Button title={t.ctSend} busy={busy} onPress={send} testID="ct-send" />
      </Card>}
      <Card testID="ct-side">
        <H2>{t.ctJoining}</H2>
        <P>{t.ctJoiningNote}</P>
        <Button small kind="line" title={t.sbJoin} onPress={() => Linking.openURL(`${WEB_URL}/join`)} testID="ct-join" />
        <H2>{t.ctMembers}</H2>
        <P>{t.ctMembersNote}</P>
        <Button small kind="line" title={t.ctOpenMessages} onPress={() => router.push(me ? '/messages' : '/sign-in')} testID="ct-messages" />
      </Card>
    </Screen>
  );
}
