import React, { useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Card, H2, P, Button, Field, Notice } from './ui';
import { api } from '../lib/api';
import { errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';

// Feature self-explanation audit E-20: the host scans a guest's ticket QR code at the door (POST /v1/events/:id/check-in, the code
// the guest's My ticket shows). A second scan says when the guest was already checked in. The code box works where there is no camera.
export function TicketScan({ eventId, att, onDone }: { eventId: string; att: { id: string; name: string | null }[]; onDone: () => void }) {
  const { t, locale } = useI18n();
  const [perm, request] = useCameraPermissions();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const last = useRef('');
  const time = (iso: string) => new Intl.DateTimeFormat(locale === 'es' ? 'es-US' : 'en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }).format(new Date(iso));
  const check = async (raw: string) => {
    const c = raw.trim();
    if (!c || busy) return;
    setBusy(true); setMsg(null);
    try {
      const r = await api<{ alreadyCheckedIn: boolean; name: string | null; checkedInAt?: string; quantity: number }>(`/v1/events/${eventId}/check-in`, { body: { code: c } });
      // The check-in answer can leave the name out for the host; the door list has it by registration.
      const who = r.name ?? att.find(a => a.id === c.split(':')[2])?.name ?? t.guest;
      setMsg(r.alreadyCheckedIn ? { tone: 'info', text: t.tksAlready.replace('{name}', who).replace('{time}', r.checkedInAt ? time(r.checkedInAt) : '') }
        : { tone: 'ok', text: t.tksDone.replace('{name}', who) });
      setCode('');
      onDone();
    } catch (e) {
      setMsg({ tone: 'error', text: /^thenet:ticket:/.test(c) ? errorText(e, t) : t.tksNotTicket });
    } finally { setBusy(false); }
  };
  return <Card testID="ticket-scan">
    <H2>{t.tksTitle}</H2>
    <P muted style={{ fontSize: 13 }}>{t.tksNote}</P>
    {msg ? <Notice tone={msg.tone} testID="ticket-scan-msg">{msg.text}</Notice> : null}
    {Platform.OS !== 'web' && perm ? (perm.granted ? <View style={{ height: 280, borderRadius: 14, overflow: 'hidden', marginBottom: 12 }}>
      <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={({ data }) => { if (data !== last.current) { last.current = data; check(data); } }} />
    </View> : perm.canAskAgain ? <Button title={t.tksCamera} onPress={request} testID="ticket-camera" /> : <Notice>{t.cameraDenied}</Notice>) : null}
    <Field label={t.tksCode} value={code} onChangeText={setCode} autoCapitalize="none" autoCorrect={false} onSubmitEditing={() => check(code)} testID="ticket-code" />
    <Button small kind="line" title={t.doorCheckIn} busy={busy} disabled={!code.trim()} onPress={() => check(code)} testID="ticket-check" />
  </Card>;
}
