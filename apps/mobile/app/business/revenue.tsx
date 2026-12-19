import React, { useEffect, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Screen, H2, P, Card, Field, Button, ListItem, LoadState, Notice, Eyebrow, Divider } from '../../src/components/ui';
import { TallyCard } from '../../src/components/blocks';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { money, day, parseDollars, todayIso } from '../../src/lib/format';
import type { Business, Network } from '../../src/lib/types';
import { withMember } from '../../src/components/membergate';

type Report = { id: string; fromBusiness: { id: string; name: string }; amountCents: number; earnedOn: string; note: string | null };
type Data = { reports: Report[]; generated: { amountCents: number; reports: number; businesses: number }; given: { amountCents: number; reports: number; businesses: number }; network: Network; rule: string };

// Member-to-Member Revenue, the simple version Steven set: each member reports revenue they generated from a
// relationship with a member they met in THE NET. Totals are added up as entered. Information only.
function Revenue() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const { data, error, loading, offline, reload } = useLoad(() => api<Data>(`/v1/revenue-reports?businessId=${business!.id}`), [business?.id], 'revenue-' + business?.id);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Business[]>([]);
  const [from, setFrom] = useState<Business | null>(null);
  // "We did business" on an inquiry opens this form with that member business chosen (website RR-181, /portal/numbers?fromBiz=).
  const { fromBiz } = useLocalSearchParams<{ fromBiz?: string }>();
  useEffect(() => {
    if (!fromBiz || !/^[0-9a-f-]{36}$/.test(fromBiz) || fromBiz === business?.id) return;
    api<{ business: Business }>(`/v1/businesses/${fromBiz}`).then(r => setFrom(r.business)).catch(() => {});
  }, [fromBiz, business?.id]);
  const [amount, setAmount] = useState('');
  const [earned, setEarned] = useState(todayIso());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  useEffect(() => {
    if (from || q.trim().length < 2) { setHits([]); return; }
    const h = setTimeout(() => api<{ businesses: Business[] }>(`/v1/businesses?limit=8&q=${encodeURIComponent(q.trim())}`).then(r => setHits(r.businesses.filter(b => b.id !== business?.id))).catch(() => setHits([])), 300);
    return () => clearTimeout(h);
  }, [q, from, business?.id]);
  const cents = parseDollars(amount);
  const submit = async () => {
    setBusy(true); setMsg(null);
    try {
      await api('/v1/revenue-reports', { body: { businessId: business!.id, fromBusinessId: from!.id, amountCents: cents, earnedOn: earned.trim(), note: note.trim() || undefined } });
      setMsg({ tone: 'ok', text: t.reportSaved }); setFrom(null); setQ(''); setAmount(''); setNote(''); setEarned(todayIso());
      reload();
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  const remove = async (id: string) => {
    try { await api(`/v1/revenue-reports/${id}/delete`, { method: 'POST' }); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  return (
    <Screen testID="revenue" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data ? <>
        <Card testID="revenue-mine">
          <Eyebrow>{t.generated}</Eyebrow>
          <H2>{money(data.generated.amountCents, locale) || money(0, locale)}</H2>
          <P muted>{data.generated.reports} {data.generated.reports === 1 ? t.m2mReport1 : t.m2mReports}</P>
          <Divider />
          <Eyebrow>{t.given}</Eyebrow>
          <H2>{money(data.given.amountCents, locale) || money(0, locale)}</H2>
          <P muted>{data.given.reports} {data.given.reports === 1 ? t.m2mReport1 : t.m2mReports}</P>
        </Card>
        <TallyCard n={data.network} />
      </> : null}
      <H2>{t.reportRevenue}</H2>
      {msg ? <Notice tone={msg.tone} testID="revenue-result">{msg.text}</Notice> : null}
      {from ? <ListItem testID="revenue-from" title={from.name} subtitle={t.fromMember} onPress={() => setFrom(null)} right={<P muted>{t.remove}</P>} />
        : <>
          <Field label={t.fromMember} placeholder={t.chooseMember} value={q} onChangeText={setQ} testID="revenue-search" autoCorrect={false} />
          {hits.map(b => <ListItem key={b.id} testID="revenue-hit" title={b.name} subtitle={b.city} onPress={() => setFrom(b)} />)}
        </>}
      <Field label={t.amount} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" testID="revenue-amount" />
      <Field label={t.earnedOn} value={earned} onChangeText={setEarned} testID="revenue-date" autoCorrect={false} />
      <Field label={t.note} value={note} onChangeText={setNote} testID="revenue-note" maxLength={500} />
      <Button testID="revenue-submit" title={t.reportRevenue} busy={busy} disabled={!from || !cents || !/^\d{4}-\d{2}-\d{2}$/.test(earned.trim())} onPress={submit} />
      {data ? <>
        <Divider />
        {data.reports.length ? data.reports.map(r => <ListItem key={r.id} testID="revenue-row" title={`${money(r.amountCents, locale)} · ${r.fromBusiness.name}`} subtitle={[day(r.earnedOn, locale), r.note].filter(Boolean).join(' · ')}
          right={<P muted onPress={() => remove(r.id)}>{t.remove}</P>} />) : <P muted>{t.noReports}</P>}
        <P muted style={{ fontSize: 13, marginTop: 12 }}>{t.m2mExplain}</P>
      </> : null}
    </Screen>
  );
}

export default withMember(Revenue, true);
