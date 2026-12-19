import React, { useState } from 'react';
import { Linking, Text } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, P, Chip, Row, Card, Button, Field, Notice, LoadState, Eyebrow } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { dateTime } from '../../src/lib/format';
import { color } from '../../src/theme';
import type { Strings } from '../../src/lib/strings';
import { withMember } from '../../src/components/membergate';

type Guest = { id: string; name: string; email: string; message: string; createdAt: string; crmContactId: string | null; listing: { id: string; name: string } };
type PageQ = { id: string; page: string; via: string; spotlight: string | null; campaign?: string | null; name: string; email: string; message: string; createdAt: string; crmContactId: string | null; signedIn: boolean };
type Inq = { id: string; kind: string; status: string; message: string; sellerReply: string | null; preferredAt: string | null; quantity: number | null; createdAt: string; listing: { name: string }; seller: { businessId: string; name: string }; from: { name: string | null; businessId: string | null; business: string | null } };

// Storefront inquiries from GET /v1/ecosystem/inquiries: what the business received (reply, decline, close) and what the member sent (withdraw).
function Inquiries() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [box, setBox] = useState<'received' | 'sent' | 'guests' | 'pages'>(params.tab === 'pages' && business ? 'pages' : 'received');
  const [reply, setReply] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const { data, error, loading, reload } = useLoad(() => api<{ sent: Inq[]; received: Inq[] | null }>(`/v1/ecosystem/inquiries${business ? '?businessId=' + business.id : ''}`), [business?.id]);
  // Questions from visitors who are not signed in (website RR-65, GET /v1/ecosystem/guest-inquiries); for owners, managers and sales reps.
  const guests = useLoad(() => box === 'guests' && business ? api<{ inquiries: Guest[] }>(`/v1/ecosystem/guest-inquiries?businessId=${business.id}`).then(r => r.inquiries) : Promise.resolve(null), [box, business?.id]);
  // Questions from my story page, my Spotlight page or a scan of my page QR code (website RR-86, GET /v1/pages/:biz/inquiries).
  const pages = useLoad(() => box === 'pages' && business ? api<{ inquiries: PageQ[] }>(`/v1/pages/${business.id}/inquiries`).then(r => r.inquiries) : Promise.resolve(null), [box, business?.id]);
  const pageLabel = (q: PageQ) => q.page === 'sponsor' ? (q.campaign ? `${t.pqCampaign}: ${q.campaign}` : t.pqSponsor) : q.page === 'spotlight' ? `${t.pqSpotlight}${q.spotlight ? `: ${q.spotlight}` : ''}` : q.via === 'qr' ? t.pqQr : t.pqStory;
  const act = (id: string, action: string, body: Record<string, string> = {}) => async () => {
    setMsg(null);
    try { await api(`/v1/ecosystem/inquiries/${id}`, { body: { action, ...body } }); setMsg({ tone: 'ok', text: t.inquiryUpdated }); setReply(r => ({ ...r, [id]: '' })); reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const list = box === 'received' ? data?.received ?? [] : box === 'sent' ? data?.sent ?? [] : [];
  const closed = (s: string) => ['closed', 'declined', 'withdrawn'].includes(s);
  return (
    <Screen testID="inquiries" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Row style={{ marginBottom: 12 }}>
        <Chip testID="inq-received" label={`${t.inquiriesReceived}${data?.received ? ' ' + data.received.length : ''}`} active={box === 'received'} onPress={() => setBox('received')} />
        {business ? <Chip testID="inq-guests" label={t.gqTab} active={box === 'guests'} onPress={() => setBox('guests')} /> : null}
        {business ? <Chip testID="inq-pages" label={t.pqTab} active={box === 'pages'} onPress={() => setBox('pages')} /> : null}
        <Chip testID="inq-sent" label={`${t.inquiriesSent}${data ? ' ' + data.sent.length : ''}`} active={box === 'sent'} onPress={() => setBox('sent')} />
      </Row>
      {msg ? <Notice tone={msg.tone} testID="inq-result">{msg.text}</Notice> : null}
      <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
      {box === 'guests' ? <>
        <P muted style={{ fontSize: 13 }}>{t.gqNote}</P>
        <LoadState loading={guests.loading} error={guests.error} onRetry={guests.reload} hasData={!!guests.data} />
        {guests.data && !guests.data.length ? <P muted testID="guest-none">{t.gqNone}</P> : null}
        {guests.data?.map(q => <Card key={q.id} testID="guest-inquiry">
          <Eyebrow>{t.gqNotVerified}</Eyebrow>
          <Text style={{ fontWeight: '700', color: color.emerald950 }}>{q.listing.name}</Text>
          <P muted style={{ fontSize: 12 }}>{`${t.from} ${q.name} · `}<Text accessibilityRole="link" onPress={() => Linking.openURL(`mailto:${q.email}`)}>{q.email}</Text>{` · ${dateTime(q.createdAt, locale)}`}</P>
          <P>{q.message}</P>
          {q.crmContactId ? <Button small kind="line" title={t.gqOpenCrm} onPress={() => router.push(`/business/contact/${q.crmContactId}`)} testID="guest-open-crm" /> : null}
        </Card>)}
      </> : null}
      {box === 'pages' ? <>
        <P muted style={{ fontSize: 13 }}>{t.pqNote}</P>
        <LoadState loading={pages.loading} error={pages.error} onRetry={pages.reload} hasData={!!pages.data} />
        {pages.data && !pages.data.length ? <P muted testID="page-none">{t.pqNone}</P> : null}
        {pages.data?.map(q => <Card key={q.id} testID="page-inquiry">
          <Eyebrow>{q.signedIn ? t.pqSignedIn : t.gqNotVerified}</Eyebrow>
          <Text style={{ fontWeight: '700', color: color.emerald950 }}>{pageLabel(q)}</Text>
          <P muted style={{ fontSize: 12 }}>{`${t.from} ${q.name} · `}<Text accessibilityRole="link" onPress={() => Linking.openURL(`mailto:${q.email}`)}>{q.email}</Text>{` · ${dateTime(q.createdAt, locale)}`}</P>
          <P>{q.message}</P>
          {q.crmContactId ? <Button small kind="line" title={t.gqOpenCrm} onPress={() => router.push(`/business/contact/${q.crmContactId}`)} testID="page-open-crm" /> : null}
        </Card>)}
      </> : null}
      {data && box !== 'guests' && box !== 'pages' && !list.length ? <P muted>{t.noInquiries}</P> : null}
      {list.map(q => <Card key={q.id} testID="inquiry-row">
        <Eyebrow>{(t[('inq_' + q.status) as keyof Strings] as string) ?? q.status}</Eyebrow>
        <Text style={{ fontWeight: '700', color: color.emerald950 }}>{q.listing.name}</Text>
        <P muted style={{ fontSize: 12 }}>{box === 'received' ? `${t.from} ${[q.from.name, q.from.business].filter(Boolean).join(' · ')}` : q.seller.name} · {dateTime(q.createdAt, locale)}</P>
        {q.kind === 'booking' ? <P testID="inquiry-booking" style={{ fontSize: 13 }}>{`${t.bookingRequest}${q.preferredAt ? ` · ${t.bookingWhen} ${dateTime(q.preferredAt, locale)}` : ''}`}</P> : null}
        {q.quantity ? <P muted style={{ fontSize: 13 }}>{`${t.quantityLabel} ${q.quantity}`}</P> : null}
        <P>{q.message}</P>
        {q.sellerReply ? <P testID="inquiry-reply-text"><Text style={{ fontWeight: '700' }}>{t.yourReply}: </Text>{q.sellerReply}</P> : null}
        {box === 'received' && !closed(q.status) ? <>
          <Field label={t.replyToInquiry} value={reply[q.id] ?? ''} onChangeText={v => setReply(r => ({ ...r, [q.id]: v }))} multiline maxLength={2000} testID="inquiry-reply" />
          <Row>
            <Button small title={t.sendReply} disabled={!(reply[q.id] ?? '').trim()} onPress={act(q.id, 'reply', { reply: (reply[q.id] ?? '').trim() })} testID="inquiry-reply-send" />
            {q.kind === 'booking' && q.status !== 'booked' ? <Button small kind="line" title={t.confirmBooking} onPress={act(q.id, 'book')} testID="inquiry-book" /> : null}
            <Button small kind="line" title={t.decline} onPress={act(q.id, 'decline')} testID="inquiry-decline" />
            <Button small kind="line" title={t.closeInquiry} onPress={act(q.id, 'close')} testID="inquiry-close" />
          </Row>
        </> : null}
        {box === 'sent' && !closed(q.status) ? <Button small kind="line" title={t.withdraw} onPress={act(q.id, 'withdraw')} testID="inquiry-withdraw" /> : null}
        {/* Website RR-181: record what a deal with a member business brought in. The deal itself is settled between the two businesses, not through THE NET. */}
        {q.status !== 'withdrawn' && business && (box === 'received' ? q.from.businessId : q.seller.businessId) ? <>
          <P accessibilityRole="link" testID="did-business" style={{ fontSize: 14, textDecorationLine: 'underline', fontWeight: '700' }}
            onPress={() => router.push({ pathname: '/business/revenue', params: { fromBiz: box === 'received' ? q.from.businessId! : q.seller.businessId } })}>{t.wdbLink}</P>
          {box === 'received' ? <P muted style={{ fontSize: 13 }} testID="did-business-note">{t.wdbNote.replace('{business}', q.from.business ?? '')}</P> : null}
        </> : null}
      </Card>)}
    </Screen>
  );
}

export default withMember(Inquiries, false);
