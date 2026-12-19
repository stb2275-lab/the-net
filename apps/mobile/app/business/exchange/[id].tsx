import React, { useState } from 'react';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Screen, P, H1, H2, Row, LoadState, Card, Button, Field, Notice, Eyebrow } from '../../../src/components/ui';
import { SaveButton } from '../../../src/components/save';
import { api } from '../../../src/lib/api';
import { useLoad } from '../../../src/lib/useLoad';
import { useI18n } from '../../../src/lib/i18n';
import { useSession } from '../../../src/lib/session';
import { errorText } from '../../../src/lib/errors';
import { dateTime, money } from '../../../src/lib/format';
import { withMember } from '../../../src/components/membergate';

type Biz = { id: string; name: string; slug: string | null };
type Detail = { post: { id: string; kind: 'wanted' | 'barter'; title: string; details: string; offering: string | null; seeking: string | null; estimatedValueCents: number | null; status: string; owner: boolean; business: Biz; createdAt: string };
  responses: { id: string; message: string; status: string; business: Biz; createdAt: string }[] };

// One Business Wanted or bartering post (GET /v1/network/exchange/:id). The posting business accepts or declines responses and can close it;
// another member business responds once while it is open.
function ExchangeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale } = useI18n();
  const { business } = useSession();
  const tx = t as unknown as Record<string, string>;
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [text, setText] = useState('');
  const { data, error, loading, offline, reload } = useLoad(() => api<Detail>(`/v1/network/exchange/${id}`), [id], `exchange-${id}`);
  const run = (fn: () => Promise<unknown>) => async () => { setMsg(null); try { await fn(); setMsg({ tone: 'ok', text: t.nwSaved }); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } };
  const x = data?.post;
  const st = (s: string) => tx[`nwSt_${s}`] ?? s;
  const responded = !!data?.responses.some(r => r.business.id === business?.id);
  return (
    <Screen testID="exchange" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Stack.Screen options={{ title: x?.title ?? (x?.kind === 'barter' ? t.nwTabBarter : t.nwTabWanted) }} />
      {msg ? <Notice tone={msg.tone} testID="ex-msg">{msg.text}</Notice> : null}
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {x ? <>
        <Eyebrow>{`${x.kind === 'barter' ? t.nwTabBarter : t.nwTabWanted} · ${st(x.status)}`}</Eyebrow>
        <H1>{x.title}</H1>
        <P muted style={{ fontSize: 13 }} accessibilityRole={x.business.slug ? 'link' : undefined} onPress={x.business.slug ? () => router.push(`/m/${x.business.slug}`) : undefined}>
          {`${x.business.name} · ${dateTime(x.createdAt, locale)}${x.estimatedValueCents != null ? ` · ${t.nwEstimated} ${money(x.estimatedValueCents, locale)}` : ''}`}</P>
        <P>{x.details}</P>
        {x.kind === 'barter' ? <Card>
          <P style={{ fontSize: 14 }} testID="ex-offering-text">{`${t.nwOffering}: ${x.offering ?? ''}`}</P>
          <P style={{ fontSize: 14 }} testID="ex-seeking-text">{`${t.nwSeeking}: ${x.seeking ?? ''}`}</P>
        </Card> : null}
        <Row><SaveButton kind="exchange" refId={x.id} testID="ex-save" onError={text => setMsg({ tone: 'error', text })} /></Row>
        <H2>{t.nwRespHeading}</H2>
        {data!.responses.length ? data!.responses.map(s => <Card key={s.id} testID="ex-response">
          <Eyebrow>{st(s.status)}</Eyebrow>
          <P style={{ fontWeight: '700' }}>{s.business.name}</P>
          <P style={{ fontSize: 14 }}>{s.message}</P>
          {x.owner && s.status === 'sent' ? <Row>
            <Button small kind="line" title={t.nwAccept} onPress={run(() => api(`/v1/network/exchange/${x.id}/responses/${s.id}`, { body: { decision: 'accepted' } }))} testID="ex-accept" />
            <Button small kind="line" title={t.nwDecline} onPress={run(() => api(`/v1/network/exchange/${x.id}/responses/${s.id}`, { body: { decision: 'declined' } }))} testID="ex-decline" />
          </Row> : null}
        </Card>) : <P muted testID="ex-no-responses">{t.nwNoResponses}</P>}
        {!x.owner && x.status === 'open' && business && !responded ? <Card testID="ex-respond">
          <Field label={t.nwYourResponse} value={text} onChangeText={setText} multiline maxLength={2000} testID="ex-response-text" />
          <Button title={t.nwRespond} disabled={text.trim().length < 5} onPress={run(async () => { await api(`/v1/network/exchange/${x.id}/responses`, { body: { businessId: business.id, message: text.trim() } }); setText(''); })} testID="ex-respond-send" />
        </Card> : null}
        {x.owner && x.status === 'open' ? <Row><Button small kind="line" title={t.nwClose} onPress={run(() => api(`/v1/network/exchange/${x.id}/status`, { body: { status: 'closed' } }))} testID="ex-close" /></Row> : null}
      </> : null}
    </Screen>
  );
}

export default withMember(ExchangeScreen, false);
