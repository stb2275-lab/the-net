import React, { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Card, H2, P, Field, Button, Row, Notice } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';

type M = { link: string; email: { subject: string; body: string }; text: string; social: string; textLimit: number };

// Website RR-129 (S25-0393): the member's invitation messages, filled in with their business, name, the network name and their own link,
// ready to edit. Email and Text open the phone's own email or messages app with the words; Copy puts them on the clipboard. THE NET sends nothing.
export function InviteMessages({ biz }: { biz: string }) {
  const { t } = useI18n();
  const { data } = useLoad(() => api<M>(`/v1/onboarding/invite-messages?businessId=${biz}`).catch(() => null), [biz]);
  const [subject, setSubject] = useState(''); const [body, setBody] = useState(''); const [text, setText] = useState(''); const [social, setSocial] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => { if (data) { setSubject(data.email.subject); setBody(data.email.body); setText(data.text); setSocial(data.social); } }, [data]);
  if (!data) return null;
  const copy = async (s: string, what: string) => {
    try { await Clipboard.setStringAsync(s); setNote(t.imCopied.replace('{what}', what)); } catch { setNote(t.imCopyBlocked); }
  };
  const open = (u: string) => Linking.openURL(u).catch(() => setNote(t.imOpenFailed));
  return (
    <Card testID="invite-messages">
      <H2>{t.imTitle}</H2>
      <P muted style={{ fontSize: 13 }}>{t.imNote}</P>
      <P style={{ fontWeight: '700', marginTop: 8 }}>{t.imEmail}</P>
      <Field label={t.imSubject} value={subject} onChangeText={setSubject} maxLength={150} testID="invite-email-subject" />
      <Field label={t.imMessage} value={body} onChangeText={setBody} maxLength={4000} multiline testID="invite-email-body" />
      <Row style={{ gap: 8 }}>
        <Button small kind="gold" title={t.imOpenEmail} onPress={() => open(`mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`)} testID="invite-email-open" />
        <Button small kind="line" title={t.imCopy} onPress={() => copy(`${subject}\n\n${body}`, t.imEmail)} testID="invite-email-copy" />
      </Row>
      <P style={{ fontWeight: '700', marginTop: 12 }}>{t.imText}</P>
      <Field label={t.imMessage} value={text} onChangeText={v => setText(v.slice(0, data.textLimit))} maxLength={data.textLimit} multiline testID="invite-text-body" />
      <P muted style={{ fontSize: 13 }} testID="invite-text-count">{t.imCount.replace('{n}', String(text.length)).replace('{max}', String(data.textLimit))}</P>
      <Row style={{ gap: 8 }}>
        <Button small kind="gold" title={t.imOpenText} onPress={() => open(`sms:?&body=${encodeURIComponent(text)}`)} testID="invite-text-open" />
        <Button small kind="line" title={t.imCopy} onPress={() => copy(text, t.imText)} testID="invite-text-copy" />
      </Row>
      <P style={{ fontWeight: '700', marginTop: 12 }}>{t.imSocial}</P>
      <Field label={t.imPost} value={social} onChangeText={setSocial} maxLength={1000} multiline testID="invite-social-body" />
      <Button small kind="gold" title={t.imCopyPost} onPress={() => copy(social, t.imPost)} testID="invite-social-copy" />
      {note ? <Notice tone="ok" testID="invite-note">{note}</Notice> : null}
    </Card>
  );
}
