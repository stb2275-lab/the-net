import React, { useState } from 'react';
import { View, Linking } from 'react-native';
import { router } from 'expo-router';
import { Screen, H1, H2, P, Eyebrow, Card, Button, Field, Notice, Chip, Row, LoadState } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { money } from '../../src/lib/format';
import { WEB_URL } from '../../src/lib/config';

// Website RR-190: the public sponsor page, the same records and wording as the website's /sponsors. Why companies sponsor, live network facts
// (a figure that is zero is left out), the packages the office sets, the monthly report layout, current sponsors, the steps and a request for a conversation.
type Tier = { id: string; key: string; name: string; kind: string; priceCents: number | null; interval: string | null; benefits: string[] | null; fits: string | null; activeLimit: number | null;
  categoryExclusive: boolean; placements: string[] | null; introsPerQuarter: number | null; speakingSeats: number | null; spotlightInterviews: number | null; spotsLeft: number | null };
type Facts = { memberBusinesses: number; industries: number; networkEvents: number; spotlightFeatures: number; reportedCents: number };

export default function Sponsors() {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { me } = useSession();
  const { data, error, loading, offline, reload } = useLoad(async () => {
    const [tiers, current, facts] = await Promise.all([
      api<{ tiers: Tier[] }>('/v1/spotlight/sponsors/tiers', { auth: false }).then(r => r.tiers),
      api<{ sponsors: { slug: string; name: string; tier: string }[] }>('/v1/spotlight/sponsors/current', { auth: false }).then(r => r.sponsors),
      api<Facts>('/v1/spotlight/sponsors/facts', { auth: false }).catch(() => null),
    ]);
    return { tiers, current, facts };
  }, [], 'sponsors-page');
  const f = data?.facts;
  const facts: [number, string, string][] = f ? [[f.memberBusinesses, String(f.memberBusinesses), t.spgFactMembers], [f.industries, String(f.industries), t.spgFactIndustries],
    [f.networkEvents, String(f.networkEvents), t.spgFactEvents], [f.spotlightFeatures, String(f.spotlightFeatures), t.spgFactSpot],
    [f.reportedCents, money(f.reportedCents, locale), t.spgFactReported]].filter(x => (x[0] as number) > 0) as [number, string, string][] : [];
  const tiers = data?.tiers ?? [];

  const blank = { company: '', contactName: me?.user.displayName ?? '', email: me?.user.email ?? '', phone: '', interest: '', message: '' };
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const valid = form.company.trim().length >= 2 && form.contactName.trim().length >= 2 && /^\S+@\S+\.\S+$/.test(form.email.trim());
  const send = async () => {
    setMsg(null); setBusy(true);
    try {
      const o = (v: string) => v.trim() ? v.trim() : undefined;
      await api('/v1/spotlight/sponsors/inquiries', { auth: false, body: { company: form.company.trim(), contactName: form.contactName.trim(), email: form.email.trim(), phone: o(form.phone), interest: o(form.interest), message: o(form.message) } });
      setMsg({ tone: 'ok', text: t.spgSent }); setForm(blank);
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };

  const reasons = [1, 2, 3, 4, 5].map(n => [tx[`spgR${n}`], tx[`spgR${n}d`]]);
  const steps = [1, 2, 3, 4, 5].map(n => [tx[`spgS${n}`], tx[`spgS${n}d`]]);
  const spots = (x: Tier) => x.spotsLeft == null ? t.spgOpen : x.spotsLeft === 0 ? t.spgFull : x.spotsLeft === 1 ? t.spgOneSpot : t.spgSpots.replace('{n}', String(x.spotsLeft));
  return (
    <Screen testID="sponsors-page" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Eyebrow>{t.spgEyebrow}</Eyebrow>
      <H1>{t.spgTitle}</H1>
      <P muted>{t.spgLede}</P>
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {facts.length ? <View testID="sp-facts">{facts.map(([, v, l]) => <Card key={l} testID="sp-fact"><P style={{ fontSize: 26, fontWeight: '700' }}>{v}</P><P muted style={{ fontSize: 13 }}>{l}</P></Card>)}</View> : null}
      <H2>{t.spgWhy}</H2>
      <View testID="sp-reasons">{reasons.map(([h, d]) => <Card key={h} testID="sp-reason"><P style={{ fontWeight: '700' }}>{h}</P><P style={{ fontSize: 14 }}>{d}</P></Card>)}</View>
      <H2>{t.spgPackages}</H2>
      {data && tiers.length ? <View testID="sp-packages">{tiers.map(x => <Card key={x.id} testID="sp-package">
        <P style={{ fontWeight: '700', fontSize: 18 }}>{x.name}</P>
        <P muted style={{ fontSize: 13 }} testID="sp-price">{x.priceCents != null ? `${money(x.priceCents, locale)} ${tx[`spgPer_${x.interval}`] ?? ''}`.trim() : t.spgPriceAsk}</P>
        {x.fits ? <P style={{ fontSize: 14 }}>{`${t.spgFits} ${x.fits}`}</P> : null}
        {x.categoryExclusive ? <P style={{ fontSize: 14 }} testID="sp-line">{`• ${t.spgExclusive}`}</P> : null}
        {x.spotlightInterviews ? <P style={{ fontSize: 14 }} testID="sp-line">{`• ${x.spotlightInterviews === 1 ? t.spgInterview1 : t.spgInterviews.replace('{n}', String(x.spotlightInterviews))}`}</P> : null}
        {x.speakingSeats ? <P style={{ fontSize: 14 }} testID="sp-line">{`• ${x.speakingSeats === 1 ? t.spgSeat1 : t.spgSeats.replace('{n}', String(x.speakingSeats))}`}</P> : null}
        {x.introsPerQuarter ? <P style={{ fontSize: 14 }} testID="sp-line">{`• ${t.spgIntros.replace('{n}', String(x.introsPerQuarter))}`}</P> : null}
        {(x.placements ?? []).length ? <P style={{ fontSize: 14 }} testID="sp-line">{`• ${t.spgShownIn.replace('{list}', (x.placements ?? []).join(', '))}`}</P> : null}
        {(x.benefits ?? []).map(b => <P key={b} style={{ fontSize: 14 }} testID="sp-line">{`• ${b}`}</P>)}
        <P style={{ fontSize: 14 }} testID="sp-line">{`• ${t.spgMonthly}`}</P>
        <P style={{ fontSize: 13, marginTop: 6, fontWeight: '700' }} testID="sp-spots">{spots(x)}</P>
      </Card>)}</View> : data ? <P muted testID="sp-no-packages">{t.spgNoPackages}</P> : null}
      <Card testID="sp-report-sample">
        <H2>{t.spgReportTitle}</H2>
        <P muted style={{ fontSize: 13 }}>{t.spgReportNote}</P>
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => <P key={n} style={{ fontSize: 14 }} testID="sp-report-line">{tx[`spgRep${n}`]}</P>)}
      </Card>
      <Card dark testID="sp-current">
        <Eyebrow light>{t.spgCurrent}</Eyebrow>
        {(data?.current ?? []).length ? (data?.current ?? []).map(s => <P key={s.slug} accessibilityRole="link" onPress={() => router.push(`/sponsors/${s.slug}`)} testID="sp-current-row" light style={{ paddingVertical: 4 }}>{`${s.name} · ${s.tier}`}</P>)
          : data ? <P light testID="sp-founding">{t.spgFounding}</P> : null}
      </Card>
      <H2>{t.spgHow}</H2>
      <View testID="sp-steps">{steps.map(([h, d], i) => <View key={h} testID="sp-step" style={{ marginBottom: 8 }}><P style={{ fontWeight: '700' }}>{`${i + 1}. ${h}`}</P><P muted style={{ fontSize: 13 }}>{d}</P></View>)}</View>
      <Button title={t.spgStart} onPress={() => router.push(me ? '/business/sponsorship' : '/sign-in')} testID="sp-start" />
      <Button title={t.spgJoin} kind="line" onPress={() => Linking.openURL(`${WEB_URL}/join`)} testID="sp-join" />
      {/* Website RR-223 (Steven 19 December 2026 12:06 UTC): every sponsor package includes a paid membership. */}
      <P style={{ fontSize: 13 }} testID="sp-membership-included">{t.spgIncluded}</P>
      <Card testID="sp-inquiry">
        <H2>{t.spgTalk}</H2>
        {msg ? <Notice tone={msg.tone} testID={msg.tone === 'ok' ? 'sp-sent' : 'sp-error'}>{msg.text}</Notice> : null}
        <Field label={t.spgCompany} value={form.company} onChangeText={v => setForm({ ...form, company: v })} maxLength={160} testID="sp-company" />
        <Field label={t.yourName} value={form.contactName} onChangeText={v => setForm({ ...form, contactName: v })} maxLength={120} testID="sp-name" />
        <Field label={t.email} value={form.email} onChangeText={v => setForm({ ...form, email: v })} maxLength={200} autoCapitalize="none" keyboardType="email-address" testID="sp-email" />
        <Field label={t.phone} value={form.phone} onChangeText={v => setForm({ ...form, phone: v })} maxLength={40} keyboardType="phone-pad" testID="sp-phone" />
        <P style={{ fontSize: 13, marginBottom: 4 }}>{t.spgInterest}</P>
        <Row style={{ marginBottom: 8 }}>
          <Chip label={t.spgNotSure} active={!form.interest} onPress={() => setForm({ ...form, interest: '' })} testID="sp-interest-none" />
          {tiers.map(x => <Chip key={x.key} label={x.name} active={form.interest === x.name} onPress={() => setForm({ ...form, interest: x.name })} testID="sp-interest" />)}
        </Row>
        <Field label={t.spgWant} value={form.message} onChangeText={v => setForm({ ...form, message: v })} maxLength={2000} multiline testID="sp-message" />
        <Button title={t.spgAsk} busy={busy} disabled={!valid} onPress={send} testID="sp-send" />
      </Card>
    </Screen>
  );
}
