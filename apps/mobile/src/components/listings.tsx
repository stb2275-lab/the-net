import React, { useState } from 'react';
import { Text } from 'react-native';
import { Card, P, Button, Field, Notice, Eyebrow } from './ui';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';
import { errorText } from '../lib/errors';
import { money, zonedIso } from '../lib/format';
import { Row, Chip } from './ui';
import { color } from '../theme';
import { router } from 'expo-router';

export type PublicListing = { id: string; kind: string; name: string; description: string | null; pricingMode: 'fixed' | 'range' | 'request'; priceCents: number | null;
  priceMinCents: number | null; priceMaxCents: number | null; memberPriceCents?: number | null; primaryAction?: string | null; businessId?: string; businessName?: string | null; businessSlug?: string | null };

// Storefront buttons keep the buyer on THE NET (website RR-181, Steven 19 Dec 2026): each opens the question form for that item; nothing is sold or paid here.
export const LISTING_ACTIONS = ['request_quote', 'book_now', 'schedule_consultation', 'request_information'] as const;
export const actionLabel = (t: Record<string, unknown>, a?: string | null) => (t[`lsAct_${a ?? ''}`] as string | undefined) ?? (t.lsActFallback as string);

// A member business's published product or service with an inquiry form (POST /v1/ecosystem/listings/:id/inquiries). No payment happens in the app.
export function ListingCard({ l, own, by }: { l: PublicListing; own: boolean; by?: boolean }) {
  const { t, locale } = useI18n();
  const { me, business } = useSession();
  const [open, setOpen] = useState(false);
  // Opening the question form counts one view of this product or service for its business (website RR-89, POST /v1/pages/views); the API ignores the business's own people.
  const openForm = () => { setOpen(true); if (!own) api('/v1/pages/views', { body: { kind: 'listing', listingId: l.id } }).catch(() => {}); }; const [msg, setMsg] = useState(''); const [consent, setConsent] = useState(false);
  const [note, setNote] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const bookable = ['service', 'consultation'].includes(l.kind);
  const [kind, setKind] = useState<'inquiry' | 'booking'>('inquiry');
  const [date, setDate] = useState(''); const [time, setTime] = useState(''); const [qty, setQty] = useState('');
  // A visitor who is not signed in asks about a public item (website RR-65, POST /v1/ecosystem/listings/:id/guest-inquiries, no sign-in).
  const [gName, setGName] = useState(''); const [gEmail, setGEmail] = useState('');
  const sendGuest = async () => {
    setNote(null);
    try { await api(`/v1/ecosystem/listings/${l.id}/guest-inquiries`, { auth: false, body: { name: gName.trim(), email: gEmail.trim(), message: msg.trim(), consent: true } });
      setNote({ tone: 'ok', text: t.gqSent }); setOpen(false); setMsg(''); setConsent(false); setGName(''); setGEmail(''); }
    catch (e) { setNote({ tone: 'error', text: errorText(e, t) }); }
  };
  const guestOk = gName.trim().length > 0 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gEmail.trim()) && msg.trim().length >= 5 && consent;
  const price = l.pricingMode === 'fixed' ? money(l.priceCents, locale) : l.pricingMode === 'range' ? `${money(l.priceMinCents, locale)} – ${money(l.priceMaxCents, locale)}` : t.priceRequest;
  const send = async () => {
    setNote(null);
    // Booking requests carry a preferred time in Central time, the same as the website's storefront form; the API refuses a time in the past.
    const preferredAt = kind === 'booking' ? zonedIso(date, time) : null;
    if (kind === 'booking' && (!preferredAt || new Date(preferredAt).getTime() <= Date.now())) { setNote({ tone: 'error', text: t.bookingNeedsTime }); return; }
    try { await api(`/v1/ecosystem/listings/${l.id}/inquiries`, { body: { kind, message: msg.trim(), consent: true, ...(preferredAt ? { preferredAt } : {}), ...(qty ? { quantity: Number(qty) } : {}),
      ...(business ? { fromBusinessId: business.id } : {}) } });
      setNote({ tone: 'ok', text: t.inquirySent }); setOpen(false); setMsg(''); setConsent(false); setDate(''); setTime(''); setQty(''); setKind('inquiry'); }
    catch (e) { setNote({ tone: 'error', text: errorText(e, t) }); }
  };
  return (
    <Card testID={by ? 'featured-member-item' : 'listing-card'}>
      <Eyebrow>{({ physical: t.kindPhysical, digital: t.kindDigital, service: t.kindService, consultation: t.kindConsultation } as Record<string, string>)[l.kind] ?? l.kind}</Eyebrow>
      <Text style={{ fontSize: 16, fontWeight: '700', color: color.emerald950 }}>{l.name}</Text>
      {by && l.businessSlug ? <P style={{ fontSize: 13 }} testID="featured-member-from">{t.lsFrom.split('{name}')[0]}<Text accessibilityRole="link" style={{ textDecorationLine: 'underline' }} onPress={() => router.push(`/m/${l.businessSlug}`)}>{l.businessName}</Text>{t.lsFrom.split('{name}')[1]}</P> : null}
      <P muted>{price}{l.memberPriceCents != null ? ` · ${t.memberPrice} ${money(l.memberPriceCents, locale)}` : ''}</P>
      {l.description ? <P style={{ fontSize: 14 }}>{l.description}</P> : null}
      {note ? <Notice tone={note.tone} testID="inquiry-result">{note.text}</Notice> : null}
      {me && !own ? open ? <>
        {bookable ? <Row style={{ marginBottom: 8 }}>
          <Chip label={t.askQuestion} active={kind === 'inquiry'} onPress={() => setKind('inquiry')} testID="inquiry-kind-inquiry" />
          <Chip label={t.bookingRequest} active={kind === 'booking'} onPress={() => setKind('booking')} testID="inquiry-kind-booking" />
        </Row> : null}
        {kind === 'booking' ? <>
          <Field label={t.preferredDate} value={date} onChangeText={setDate} maxLength={10} testID="booking-date" />
          <Field label={t.preferredTime} value={time} onChangeText={setTime} maxLength={5} testID="booking-time" />
        </> : null}
        <Field label={t.quantityOpt} value={qty} onChangeText={v => setQty(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={5} testID="inquiry-qty" />
        <Field label={t.inquiryMessage} value={msg} onChangeText={setMsg} multiline maxLength={2000} testID="inquiry-message" />
        <P testID="inquiry-consent" accessibilityRole="checkbox" accessibilityState={{ checked: consent }} aria-checked={consent} onPress={() => setConsent(c => !c)}>{consent ? '☑' : '☐'} {t.inquiryConsent}</P>
        <Button small title={t.send} disabled={msg.trim().length < 5 || !consent} onPress={send} testID="inquiry-send" />
        <Button small kind="line" title={t.cancel} onPress={() => setOpen(false)} />
      </> : <Button small kind="line" title={actionLabel(t as unknown as Record<string, unknown>, l.primaryAction)} onPress={openForm} testID="inquiry-open" /> : null}
      {!me ? open ? <>
        <Field label={t.gqName} value={gName} onChangeText={setGName} maxLength={120} autoComplete="name" testID="guest-name" />
        <Field label={t.gqEmail} value={gEmail} onChangeText={setGEmail} maxLength={254} autoCapitalize="none" keyboardType="email-address" autoComplete="email" testID="guest-email" />
        <Field label={t.gqQuestion} value={msg} onChangeText={setMsg} multiline maxLength={2000} testID="guest-message" />
        <P testID="guest-consent" accessibilityRole="checkbox" accessibilityState={{ checked: consent }} aria-checked={consent} onPress={() => setConsent(c => !c)}>{consent ? '☑' : '☐'} {t.gqConsent}</P>
        <Button small title={t.gqSend} disabled={!guestOk} onPress={sendGuest} testID="guest-send" />
        <Button small kind="line" title={t.cancel} onPress={() => setOpen(false)} />
        <P muted style={{ fontSize: 13 }}>{t.gqMembers}</P>
      </> : <Button small kind="line" title={actionLabel(t as unknown as Record<string, unknown>, l.primaryAction)} onPress={openForm} testID="guest-open" /> : null}
    </Card>
  );
}
