import React, { useState } from 'react';
import { Linking } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Screen, P, H2, LoadState, Card, Button, Notice, Eyebrow } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { errorText } from '../../src/lib/errors';
import { money, day, dateTime } from '../../src/lib/format';
import { useSession } from '../../src/lib/session';
import { statusMeaning } from '../../src/lib/statusmeaning';
import { withMember } from '../../src/components/membergate';

// Payments, the same as the website's /portal/payments (/v1/payments): card payments for membership dues, sponsorships and event tickets.
// Card details are typed on Stripe's own checkout page, never in the app. Card payments run only in Stripe test mode, and only when the server has test keys.
type Payment = { id: string; purpose: string; description: string; amountCents: number; currency: string; status: string; testMode: boolean; periodStart: string | null; periodEnd: string | null; createdAt: string };
type Owed = { registrationId: string; title: string; startsAt: string; ticket: string; quantity: number; amountCents: number; currency: string };
const STRIPE = /^https:\/\/checkout\.stripe\.com\//;

function Payments() {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { business } = useSession();
  const p = useLocalSearchParams<{ paid?: string }>();
  const manager = !!business && (business.role === 'owner' || business.role === 'manager');
  const { data, error, loading, offline, reload } = useLoad(async () => {
    const [mine, biz] = await Promise.all([
      api<{ mode: string; payments: Payment[]; eventsOwed: Owed[] }>('/v1/payments'),
      manager ? api<{ payments: Payment[] }>(`/v1/payments?businessId=${business!.id}`).catch(() => ({ payments: [] as Payment[] })) : Promise.resolve({ payments: [] as Payment[] }),
    ]);
    const seen = new Set<string>();
    const all = [...mine.payments, ...biz.payments].filter(x => !seen.has(x.id) && !!seen.add(x.id)).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return { mode: mine.mode, all, owed: mine.eventsOwed };
  }, [business?.id, manager], 'payments-' + (business?.id ?? ''));
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState<string | null>(null);
  const pay = async (registrationId: string) => {
    setErr(null); setBusy(registrationId);
    try {
      const r = await api<{ url: string }>('/v1/payments/checkout', { body: { purpose: 'event', registrationId }, timeoutMs: 30_000 });
      if (!STRIPE.test(r.url)) throw new Error(t.payNoCheckout);
      await Linking.openURL(r.url);
    } catch (e) { setErr(e instanceof Error && e.message === t.payNoCheckout ? t.payNoCheckout : errorText(e, t)); }
    finally { setBusy(null); }
  };
  const on = data?.mode === 'test';
  const just = p.paid && data ? data.all.find(x => x.id === p.paid) : null;
  const period = (x: Payment) => x.periodStart ? `${day(x.periodStart.slice(0, 10), locale)}${x.periodEnd ? ` ${t.gvTo} ${day(x.periodEnd.slice(0, 10), locale)}` : ''}` : '';
  return (
    <Screen testID="payments" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <P muted style={{ fontSize: 13 }}>{t.payNote}</P>
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {err ? <Notice tone="error" testID="pay-error">{err}</Notice> : null}
      {data ? <>
        <Notice tone={on ? 'ok' : 'info'} testID="pay-mode">{on ? t.payTestMode : t.payOff}</Notice>
        {just ? <Card testID="pay-just">
          <H2>{just.status === 'paid' ? t.payReceived : t.payThanks}</H2>
          <P>{just.status === 'paid' ? `${just.description}, ${money(just.amountCents, locale, just.currency)}, ${t.payIsPaid}` : `${t.payConfirming} ${just.description}. ${t.payShowsPaid}`}</P>
        </Card> : null}
        {on && data.owed.length ? <>
          <H2>{t.payTickets}</H2>
          {data.owed.map(e => <Card key={e.registrationId} testID="pay-owed">
            <P style={{ fontWeight: '700' }}>{e.title}</P>
            <P muted style={{ fontSize: 13 }}>{`${dateTime(e.startsAt, locale)} · ${e.ticket}${e.quantity > 1 ? ` x ${e.quantity}` : ''} · ${money(e.amountCents, locale, e.currency)}`}</P>
            <Button small title={t.payTicket} busy={busy === e.registrationId} onPress={() => pay(e.registrationId)} testID="pay-ticket" />
            <P muted style={{ fontSize: 12 }}>{t.payStripeTest}</P>
          </Card>)}
        </> : null}
        <H2>{t.payHistory}</H2>
        {data.all.length ? data.all.map(x => <Card key={x.id} testID="payment">
          <Eyebrow>{`${day(x.createdAt, locale)} · ${tx[`paySt_${x.status}`] ?? x.status}${x.testMode ? ` · ${t.payTest}` : ''}`}</Eyebrow>
          {statusMeaning(t, 'payment', x.status) ? <P muted style={{ fontSize: 13 }} testID="status-meaning">{statusMeaning(t, 'payment', x.status)}</P> : null}
          <P style={{ fontWeight: '700' }}>{`${tx[`payFor_${x.purpose}`] ?? x.purpose}: ${x.description}`}</P>
          <P muted style={{ fontSize: 13 }}>{[money(x.amountCents, locale, x.currency), period(x)].filter(Boolean).join(' · ')}</P>
        </Card>) : <P muted testID="pay-none">{t.payNone}</P>}
      </> : null}
    </Screen>
  );
}

export default withMember(Payments, true, true);
