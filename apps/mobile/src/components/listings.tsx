import React, { useState } from 'react';
import { Text } from 'react-native';
import { Card, P, Button, Field, Notice, Eyebrow } from './ui';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';
import { errorText } from '../lib/errors';
import { money } from '../lib/format';
import { color } from '../theme';

export type PublicListing = { id: string; kind: string; name: string; description: string | null; pricingMode: 'fixed' | 'range' | 'request'; priceCents: number | null;
  priceMinCents: number | null; priceMaxCents: number | null; memberPriceCents?: number | null };

// A member business's published product or service with an inquiry form (POST /v1/ecosystem/listings/:id/inquiries). No payment happens in the app.
export function ListingCard({ l, own }: { l: PublicListing; own: boolean }) {
  const { t, locale } = useI18n();
  const { me, business } = useSession();
  const [open, setOpen] = useState(false); const [msg, setMsg] = useState(''); const [consent, setConsent] = useState(false);
  const [note, setNote] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const price = l.pricingMode === 'fixed' ? money(l.priceCents, locale) : l.pricingMode === 'range' ? `${money(l.priceMinCents, locale)} – ${money(l.priceMaxCents, locale)}` : t.priceRequest;
  const send = async () => {
    setNote(null);
    try { await api(`/v1/ecosystem/listings/${l.id}/inquiries`, { body: { kind: 'inquiry', message: msg.trim(), consent: true, ...(business ? { fromBusinessId: business.id } : {}) } });
      setNote({ tone: 'ok', text: t.inquirySent }); setOpen(false); setMsg(''); setConsent(false); }
    catch (e) { setNote({ tone: 'error', text: errorText(e, t) }); }
  };
  return (
    <Card testID="listing-card">
      <Eyebrow>{({ physical: t.kindPhysical, digital: t.kindDigital, service: t.kindService, consultation: t.kindConsultation } as Record<string, string>)[l.kind] ?? l.kind}</Eyebrow>
      <Text style={{ fontSize: 16, fontWeight: '700', color: color.emerald950 }}>{l.name}</Text>
      <P muted>{price}{l.memberPriceCents != null ? ` · ${t.memberPrice} ${money(l.memberPriceCents, locale)}` : ''}</P>
      {l.description ? <P style={{ fontSize: 14 }}>{l.description}</P> : null}
      {note ? <Notice tone={note.tone} testID="inquiry-result">{note.text}</Notice> : null}
      {me && !own ? open ? <>
        <Field label={t.inquiryMessage} value={msg} onChangeText={setMsg} multiline maxLength={2000} testID="inquiry-message" />
        <P testID="inquiry-consent" accessibilityRole="checkbox" accessibilityState={{ checked: consent }} onPress={() => setConsent(c => !c)}>{consent ? '☑' : '☐'} {t.inquiryConsent}</P>
        <Button small title={t.send} disabled={msg.trim().length < 5 || !consent} onPress={send} testID="inquiry-send" />
        <Button small kind="line" title={t.cancel} onPress={() => setOpen(false)} />
      </> : <Button small kind="line" title={t.inquire} onPress={() => setOpen(true)} testID="inquiry-open" /> : null}
    </Card>
  );
}
