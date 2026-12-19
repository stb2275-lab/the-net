import React, { useState } from 'react';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Screen, P, H1, H2, Row, LoadState, Card, Button, Field, Notice, Eyebrow } from '../../../src/components/ui';
import { api } from '../../../src/lib/api';
import { useLoad } from '../../../src/lib/useLoad';
import { useI18n } from '../../../src/lib/i18n';
import { useSession } from '../../../src/lib/session';
import { errorText } from '../../../src/lib/errors';
import { day, money, parseDollars } from '../../../src/lib/format';
import { withMember } from '../../../src/components/membergate';

type Party = { businessId: string; name: string; slug: string | null };
type Detail = { quote: { id: string; title: string; details: string; budgetCents: number | null; neededBy: string | null; status: string; owner: boolean; from: Party; createdAt: string };
  responses: { id: string; amountCents: number; details: string; validUntil: string | null; status: string; from: Party; createdAt: string }[] };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// One quote request (GET /v1/network/quotes/:id): the requester awards a response or closes it; another member sends a price.
function QuoteScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale } = useI18n();
  const { business } = useSession();
  const tx = t as unknown as Record<string, string>;
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [f, setF] = useState({ amount: '', validUntil: '', details: '' });
  const { data, error, loading, offline, reload } = useLoad(() => api<Detail>(`/v1/network/quotes/${id}`), [id], `quote-${id}`);
  const run = (fn: () => Promise<unknown>) => async () => { setMsg(null); try { await fn(); setMsg({ tone: 'ok', text: t.nwSaved }); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } };
  const q = data?.quote;
  const st = (s: string) => tx[`nwSt_${s}`] ?? s;
  const d = (x: string | null) => (x ? day(String(x).slice(0, 10) + 'T12:00:00', locale) : '');
  return (
    <Screen testID="quote" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Stack.Screen options={{ title: q?.title ?? t.nwTabQuotes }} />
      {msg ? <Notice tone={msg.tone} testID="quote-msg">{msg.text}</Notice> : null}
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {q ? <>
        <Eyebrow>{st(q.status)}</Eyebrow>
        <H1>{q.title}</H1>
        <P muted style={{ fontSize: 13 }} accessibilityRole={q.from.slug ? 'link' : undefined} onPress={q.from.slug ? () => router.push(`/m/${q.from.slug}`) : undefined}>
          {`${t.nwFrom} ${q.from.name} · ${d(q.createdAt)}${q.budgetCents != null ? ` · ${t.nwBudgetLbl} ${money(q.budgetCents, locale)}` : ''}${q.neededBy ? ` · ${t.nwNeededBy} ${d(q.neededBy)}` : ''}`}</P>
        <P>{q.details}</P>
        <H2>{t.nwResponses}</H2>
        {data!.responses.length ? data!.responses.map(s => <Card key={s.id} testID="quote-response">
          <Eyebrow>{st(s.status)}</Eyebrow>
          <P style={{ fontWeight: '700' }}>{`${s.from.name} · ${money(s.amountCents, locale)}`}</P>
          <P style={{ fontSize: 14 }}>{s.details}</P>
          {s.validUntil ? <P muted style={{ fontSize: 13 }}>{`${t.nwValidUntil.replace(/ \(.*\)$/, '')} ${d(s.validUntil)}`}</P> : null}
          {q.owner && q.status === 'open' ? <Button small kind="line" title={t.nwAward} onPress={run(() => api(`/v1/network/quotes/${q.id}/award`, { body: { responseId: s.id } }))} testID="quote-award" /> : null}
        </Card>) : <P muted testID="quote-no-responses">{t.nwNoResponses}</P>}
        {!q.owner && q.status === 'open' && business ? <Card testID="quote-respond">
          <H2>{t.nwSendQuote}</H2>
          <Field label={t.nwYourPrice} value={f.amount} onChangeText={v => setF({ ...f, amount: v })} keyboardType="decimal-pad" maxLength={12} testID="quote-price" />
          <Field label={t.nwValidUntil} value={f.validUntil} onChangeText={v => setF({ ...f, validUntil: v })} maxLength={10} testID="quote-valid" />
          <Field label={t.nwScope} value={f.details} onChangeText={v => setF({ ...f, details: v })} multiline maxLength={4000} testID="quote-scope" />
          <Button title={t.nwSendQuote} disabled={parseDollars(f.amount) == null || f.details.trim().length < 5 || (!!f.validUntil && !DATE.test(f.validUntil))}
            onPress={run(async () => { await api(`/v1/network/quotes/${q.id}/responses`, { body: { businessId: business.id, amountCents: parseDollars(f.amount)!, details: f.details.trim(), ...(DATE.test(f.validUntil) ? { validUntil: f.validUntil } : {}) } }); setF({ amount: '', validUntil: '', details: '' }); })} testID="quote-respond-send" />
        </Card> : null}
        {q.owner && q.status === 'open' ? <Row><Button small kind="line" title={t.nwCloseNoAward} onPress={run(() => api(`/v1/network/quotes/${q.id}/award`, { body: { close: true } }))} testID="quote-close" /></Row> : null}
      </> : null}
    </Screen>
  );
}

export default withMember(QuoteScreen, false);
