import React, { useState } from 'react';
import { Text } from 'react-native';
import { Screen, P, Chip, Row, Card, Button, Field, Notice, LoadState, Eyebrow } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { dateTime } from '../../src/lib/format';
import { color } from '../../src/theme';
import type { Strings } from '../../src/lib/strings';

type Inq = { id: string; kind: string; status: string; message: string; sellerReply: string | null; preferredAt: string | null; quantity: number | null; createdAt: string; listing: { name: string }; seller: { name: string }; from: { name: string | null; business: string | null } };

// Storefront inquiries from GET /v1/ecosystem/inquiries: what the business received (reply, decline, close) and what the member sent (withdraw).
export default function Inquiries() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const [box, setBox] = useState<'received' | 'sent'>('received');
  const [reply, setReply] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const { data, error, loading, reload } = useLoad(() => api<{ sent: Inq[]; received: Inq[] | null }>(`/v1/ecosystem/inquiries${business ? '?businessId=' + business.id : ''}`), [business?.id]);
  const act = (id: string, action: string, body: Record<string, string> = {}) => async () => {
    setMsg(null);
    try { await api(`/v1/ecosystem/inquiries/${id}`, { body: { action, ...body } }); setMsg({ tone: 'ok', text: t.inquiryUpdated }); setReply(r => ({ ...r, [id]: '' })); reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const list = box === 'received' ? data?.received ?? [] : data?.sent ?? [];
  const closed = (s: string) => ['closed', 'declined', 'withdrawn'].includes(s);
  return (
    <Screen testID="inquiries" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Row style={{ marginBottom: 12 }}>
        <Chip testID="inq-received" label={`${t.inquiriesReceived}${data?.received ? ' ' + data.received.length : ''}`} active={box === 'received'} onPress={() => setBox('received')} />
        <Chip testID="inq-sent" label={`${t.inquiriesSent}${data ? ' ' + data.sent.length : ''}`} active={box === 'sent'} onPress={() => setBox('sent')} />
      </Row>
      {msg ? <Notice tone={msg.tone} testID="inq-result">{msg.text}</Notice> : null}
      <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
      {data && !list.length ? <P muted>{t.noInquiries}</P> : null}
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
      </Card>)}
    </Screen>
  );
}
