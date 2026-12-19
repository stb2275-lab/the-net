import React, { useState } from 'react';
import { Screen, P, H2, Chip, Row, LoadState, Card, Button, Field, Notice, Eyebrow } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { errorText } from '../../src/lib/errors';
import { useSession } from '../../src/lib/session';
import { weekLabel } from '../../src/components/weeklypromotion';
import { withMember } from '../../src/components/membergate';

type R = { canAsk: boolean; weeks: string[]; requests: { id: string; weekStart: string; weekEnd: string; note: string | null; status: string }[] };
const end = (d: string) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 6); return x.toISOString().slice(0, 10); };

// Website RR-138 (C21-0163): a member business asks to be featured in a weekly business promotion and follows its requests, the same as
// /portal/promotion. Only the business and the office see requests; the office's weeks stay on the website.
function Promotion() {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { business } = useSession();
  const biz = business?.id;
  const r = useLoad(() => biz ? api<R>(`/v1/promotions/requests?businessId=${biz}`) : Promise.resolve(null), [biz]);
  const [week, setWeek] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  if (!biz) return <Screen testID="promotion"><Notice testID="promotion-none">{t.wpNeedBusiness}</Notice></Screen>;
  const d = r.data;
  const open = new Set((d?.requests ?? []).filter(x => x.status !== 'withdrawn').map(x => x.weekStart));
  const weeks = (d?.weeks ?? []).filter(w => !open.has(w));
  const pick = week && weeks.includes(week) ? week : weeks[0] ?? null;
  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setMsg(null); setBusy(key);
    try { await fn(); setMsg({ tone: 'ok', text: ok }); r.reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(null); }
  };
  const ask = () => run('ask', () => api('/v1/promotions/requests', { body: { businessId: biz, weekStart: pick, ...(note.trim() ? { note: note.trim() } : {}) } }).then(() => { setNote(''); setWeek(null); }), t.wpAsked);
  return (
    <Screen testID="promotion" refreshing={r.loading} onRefresh={r.reload} edges={['bottom']}>
      <P muted>{t.wpNote}</P>
      <LoadState loading={r.loading} error={r.error} onRetry={r.reload} hasData={!!d} />
      {msg ? <Notice tone={msg.tone} testID="promotion-msg">{msg.text}</Notice> : null}
      {d ? <>
        {d.canAsk ? <Card testID="promotion-ask">
          <H2>{t.wpAskTitle}</H2>
          <Eyebrow>{t.wpWeek}</Eyebrow>
          {weeks.length ? <Row style={{ marginBottom: 8 }}>{weeks.map(w => <Chip key={w} label={weekLabel(w, end(w), locale, t.wpTo)} active={pick === w} onPress={() => setWeek(w)} testID="promotion-week" />)}</Row>
            : <P muted testID="promotion-no-weeks">{t.wpNoWeeks}</P>}
          <Field label={t.wpNoteField} value={note} onChangeText={setNote} maxLength={200} multiline testID="promotion-note" />
          <Button title={t.wpAsk} busy={busy === 'ask'} disabled={!pick} onPress={ask} testID="promotion-ask-send" />
        </Card> : <P muted testID="promotion-readonly">{t.wpOwnerOnly}</P>}
        <H2>{t.wpYours}</H2>
        {d.requests.length ? d.requests.map(x => <Card key={x.id} testID="promotion-request" label={x.weekStart}>
          <P style={{ fontWeight: '700', marginBottom: 0 }}>{weekLabel(x.weekStart, x.weekEnd, locale, t.wpTo)}</P>
          <P testID="promotion-status" style={{ fontSize: 14 }}>{tx[`wpSt_${x.status}`] ?? x.status}</P>
          {x.note ? <P muted style={{ fontSize: 13 }}>{x.note}</P> : null}
          {d.canAsk && x.status === 'requested' ? <Button small kind="line" title={t.wpWithdraw} busy={busy === x.id}
            onPress={() => run(x.id, () => api(`/v1/promotions/requests/${x.id}/withdraw`, { body: {} }), t.wpWithdrawn)} testID="promotion-withdraw" /> : null}
        </Card>) : <P muted testID="promotion-no-requests">{t.wpNoRequests}</P>}
      </> : null}
    </Screen>
  );
}

export default withMember(Promotion, false);
