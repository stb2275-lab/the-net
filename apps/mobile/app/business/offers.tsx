import React, { useEffect, useState } from 'react';
import { Image } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, P, H2, Chip, Row, LoadState, Card, Button, Field, Notice } from '../../src/components/ui';
import { api, authHeaders, url } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { day, money, parseDollars } from '../../src/lib/format';
import { withMember } from '../../src/components/membergate';

type Offer = { id: string; businessId: string; business: string; slug: string | null; title: string; details: string; terms: string | null; startsOn: string; endsOn: string | null;
  totalLimit: number | null; perMemberLimit: number; status: 'active' | 'paused' | 'ended'; claimsUsed: number | null; remaining: number | null };
type Claim = { id: string; offerId: string; offer: string; offeredBy: string; claimant: string; code: string; status: 'claimed' | 'redeemed' | 'void'; claimedAt: string; redeemedAt: string | null;
  savingsCents: number | null; savingsConfirmedAt: string | null; savingsDisputedAt: string | null };
type Claims = { claims: Claim[]; confirmedSavingsCents: number };
type Tab = 'browse' | 'passes' | 'mine';
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// B-15 Member Offers, the same records as the website's /portal/offers (GET/POST /v1/offers, /claim, /claims, /redeem, /claims/:id/savings).
// Each claim is a single-use code with a QR pass; the offering business redeems it once, and a saving counts only after the member who received it confirms it.
function Offers() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const p = useLocalSearchParams<{ tab?: string; redeem?: string }>();
  const biz = business?.id;
  const manage = business?.role === 'owner' || business?.role === 'manager';
  const [tab, setTab] = useState<Tab>(p.tab === 'passes' || p.tab === 'mine' ? p.tab : 'browse');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [headers, setHeaders] = useState<Record<string, string> | null>(null);
  const [code, setCode] = useState(p.redeem && /^[A-Za-z2-9]{10}$/.test(p.redeem) ? p.redeem.toUpperCase() : ''); const [saving, setSaving] = useState('');
  const [f, setF] = useState({ title: '', details: '', terms: '', startsOn: '', endsOn: '', totalLimit: '', perMemberLimit: '1' });
  useEffect(() => { authHeaders().then(setHeaders); }, []);
  const { data, error, loading, offline, reload } = useLoad(async () => {
    if (tab === 'browse') return { offers: (await api<{ offers: Offer[] }>('/v1/offers')).offers.filter(o => o.businessId !== biz) };
    if (tab === 'passes') return { passes: await api<Claims>(`/v1/offers/claims?businessId=${biz}&side=claimed`) };
    const [mine, given] = await Promise.all([api<{ offers: Offer[] }>(`/v1/offers?businessId=${biz}`), api<Claims>(`/v1/offers/claims?businessId=${biz}&side=offered`)]);
    return { mine: mine.offers, given };
  }, [biz, tab], `offers-${biz}-${tab}`);
  const run = (fn: () => Promise<unknown>, ok: string | (() => string)) => async () => {
    setMsg(null);
    try { await fn(); setMsg({ tone: 'ok', text: typeof ok === 'string' ? ok : ok() }); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const pass: Record<string, string> = { claimed: t.ofReady, redeemed: t.ofRedeemed, void: t.ofVoid };
  const d = (x: string | null) => (x ? day(String(x).slice(0, 10) + 'T12:00:00', locale) : '');
  const switchTab = (k: Tab) => { setMsg(null); setTab(k); };
  if (!biz) return <Screen testID="offers" edges={['bottom']}><Notice>{t.noBusiness}</Notice></Screen>;

  let redeemedOk = '';
  const redeem = run(async () => {
    const r = await api<{ offer: string; claimant: string }>('/v1/offers/redeem', { body: { businessId: biz, code: code.trim().toUpperCase(), ...(saving.trim() ? { savingsCents: parseDollars(saving) ?? 0 } : {}) } });
    redeemedOk = `${t.ofRedeemedOk} ${r.offer} · ${r.claimant}`; setCode(''); setSaving('');
  }, () => redeemedOk);
  const post = run(async () => {
    await api('/v1/offers', { body: { businessId: biz, title: f.title.trim(), details: f.details.trim(), ...(f.terms.trim() ? { terms: f.terms.trim() } : {}),
      ...(DATE.test(f.startsOn) ? { startsOn: f.startsOn } : {}), ...(DATE.test(f.endsOn) ? { endsOn: f.endsOn } : {}),
      ...(f.totalLimit ? { totalLimit: Number(f.totalLimit) } : {}), perMemberLimit: Number(f.perMemberLimit || '1') } });
    setF({ title: '', details: '', terms: '', startsOn: '', endsOn: '', totalLimit: '', perMemberLimit: '1' });
  }, t.ofPosted);
  const datesOk = (!f.startsOn || DATE.test(f.startsOn)) && (!f.endsOn || DATE.test(f.endsOn));

  return (
    <Screen testID="offers" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <P muted style={{ fontSize: 13 }}>{t.ofNote}</P>
      <Row style={{ marginBottom: 8 }}>
        {([['browse', t.ofTabBrowse], ['passes', t.ofTabPasses], ['mine', t.ofTabMine]] as [Tab, string][]).map(([k, l]) => <Chip key={k} label={l} active={tab === k} onPress={() => switchTab(k)} testID={`offers-tab-${k}`} />)}
      </Row>
      {msg ? <Notice tone={msg.tone} testID="offers-msg">{msg.text}</Notice> : null}
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {!manage ? <P muted style={{ fontSize: 13 }}>{t.ofOwnerOnly}</P> : null}

      {tab === 'browse' && data && 'offers' in data ? (data.offers!.length ? data.offers!.map(o => <Card key={o.id} testID="offer-card">
        <P style={{ fontWeight: '700' }}>{o.title}</P>
        <P muted style={{ fontSize: 13 }} {...(o.slug ? { accessibilityRole: 'link' as const, onPress: () => router.push(`/m/${o.slug}`) } : {})}>
          {`${t.ofBy} ${o.business}${o.endsOn ? ` · ${t.ofEnds} ${d(o.endsOn)}` : ''}${o.remaining != null ? ` · ${o.remaining} ${t.ofLeft}` : ''}`}</P>
        <P>{o.details}</P>
        {o.terms ? <P muted style={{ fontSize: 13 }}>{`${t.ofTerms}: ${o.terms}`}</P> : null}
        {manage ? <Button small title={t.ofClaim} onPress={run(async () => { await api(`/v1/offers/${o.id}/claim`, { body: { businessId: biz } }); }, t.ofClaimed)} testID="offer-claim" /> : null}
      </Card>) : <P muted testID="offers-empty">{t.ofNone}</P>) : null}

      {tab === 'passes' && data && 'passes' in data ? <>
        <Card testID="offers-confirmed"><H2>{t.ofConfirmed}</H2><P>{`${money(data.passes!.confirmedSavingsCents, locale)} ${t.ofConfirmedNote}`}</P></Card>
        {data.passes!.claims.length ? data.passes!.claims.map(c => <Card key={c.id} testID="pass-card">
          <P style={{ fontWeight: '700' }}>{c.offer}</P>
          <P muted style={{ fontSize: 13 }} testID="pass-status">{`${t.ofFrom} ${c.offeredBy} · ${t.ofClaimedOn} ${d(c.claimedAt)} · ${pass[c.status] ?? c.status}`}</P>
          {c.status === 'claimed' ? <>
            {headers ? <Image testID="pass-qr" accessibilityRole="image" accessibilityLabel={`${t.ofCode} ${c.offer}`} source={{ uri: url(`/v1/offers/claims/${c.id}/qr.png`), headers }} style={{ width: 180, height: 180, alignSelf: 'center' }} /> : null}
            <P muted style={{ fontSize: 13 }}>{t.ofCode}</P>
            <P selectable testID="pass-code" style={{ fontSize: 26, fontWeight: '700', letterSpacing: 3 }}>{c.code}</P>
            <P muted style={{ fontSize: 13 }}>{`${t.ofShow} ${c.offeredBy}.`}</P>
          </> : null}
          {c.status === 'redeemed' ? <P testID="pass-redeemed" style={{ fontSize: 14 }}>{`${t.ofRedeemed} ${d(c.redeemedAt)}${c.savingsCents != null ? ` · ${t.ofSavingBy} ${c.offeredBy}: ${money(c.savingsCents, locale)}` : ''}${c.savingsConfirmedAt ? ` · ${t.ofYouConfirmed}` : c.savingsDisputedAt ? ` · ${t.ofYouDisputed}` : ''}`}</P> : null}
          {c.status === 'redeemed' && c.savingsCents != null && !c.savingsConfirmedAt && !c.savingsDisputedAt && manage ? <Row>
            <Button small title={t.ofConfirm} onPress={run(() => api(`/v1/offers/claims/${c.id}/savings`, { body: { answer: 'confirm' } }), t.ofAnswered)} testID="pass-confirm" />
            <Button small kind="line" title={t.ofDispute} onPress={run(() => api(`/v1/offers/claims/${c.id}/savings`, { body: { answer: 'dispute' } }), t.ofAnswered)} testID="pass-dispute" />
          </Row> : null}
        </Card>) : <P muted testID="passes-empty">{t.ofNoPasses}</P>}
      </> : null}

      {tab === 'mine' && data && 'mine' in data ? <>
        {manage ? <Card testID="redeem-form"><H2>{t.ofRedeemTitle}</H2>
          <Field label={t.ofCode} value={code} onChangeText={v => setCode(v.toUpperCase().replace(/[^A-Z0-9]/g, ''))} autoCapitalize="characters" maxLength={10} testID="redeem-code" />
          <Field label={t.ofSavingGiven} value={saving} onChangeText={setSaving} keyboardType="decimal-pad" maxLength={12} testID="redeem-saving" />
          <P muted style={{ fontSize: 13 }}>{t.ofRedeemNote}</P>
          <Button title={t.ofRedeem} disabled={!/^[A-Z2-9]{10}$/.test(code) || (!!saving.trim() && parseDollars(saving) == null)} onPress={redeem} testID="redeem-go" />
        </Card> : null}
        <Card testID="my-offers"><H2>{t.ofMyOffers}</H2>
          {data.mine!.length ? data.mine!.map(o => <Card key={o.id} testID="my-offer">
            <P style={{ fontWeight: '700' }}>{o.title}</P><P muted style={{ fontSize: 13 }}>{o.details}</P>
            <P style={{ fontSize: 13 }} testID="my-offer-line">{`${d(o.startsOn)}${o.endsOn ? ` – ${d(o.endsOn)}` : ''} · ${t.ofPassesClaimed} ${o.claimsUsed ?? 0}${o.totalLimit ? ` / ${o.totalLimit}` : ''} · ${o.status === 'active' ? t.ofOpen : o.status === 'paused' ? t.ofPaused : t.ofEnded}`}</P>
            {manage && o.status !== 'ended' ? <Row>
              <Button small kind="line" title={o.status === 'active' ? t.ofPause : t.ofOpenAgain} onPress={run(() => api(`/v1/offers/${o.id}/status`, { body: { status: o.status === 'active' ? 'paused' : 'active' } }), t.ofSaved)} testID="my-offer-toggle" />
              <Button small kind="line" title={t.ofEnd} onPress={run(() => api(`/v1/offers/${o.id}/status`, { body: { status: 'ended' } }), t.ofSaved)} testID="my-offer-end" />
            </Row> : null}
          </Card>) : <P muted testID="my-offers-empty">{t.ofNoOffers}</P>}
        </Card>
        <Card testID="given-claims"><H2>{t.ofClaimsFromMine}</H2>
          <P muted style={{ fontSize: 13 }} testID="given-savings">{`${t.ofSavingsGiven}: ${money(data.given!.confirmedSavingsCents, locale)}`}</P>
          {data.given!.claims.length ? data.given!.claims.map(c => <P key={c.id} testID="given-claim" style={{ fontSize: 14 }}>
            {`${c.claimant} · ${c.offer} · ${d(c.claimedAt)} · ${pass[c.status] ?? c.status}${c.savingsCents != null ? ` · ${money(c.savingsCents, locale)}, ${c.savingsConfirmedAt ? t.ofConfirmedTag : c.savingsDisputedAt ? t.ofDisputedTag : t.ofWaiting}` : ''}`}</P>)
            : <P muted>{t.ofNoClaims}</P>}
        </Card>
        {manage ? <Card testID="offer-form"><H2>{t.ofPost}</H2>
          <Field label={t.ofName} value={f.title} onChangeText={v => setF({ ...f, title: v })} maxLength={120} testID="offer-title" />
          <Field label={t.ofDetails} value={f.details} onChangeText={v => setF({ ...f, details: v })} multiline maxLength={2000} testID="offer-details" />
          <Field label={t.ofTerms} value={f.terms} onChangeText={v => setF({ ...f, terms: v })} multiline maxLength={2000} testID="offer-terms" />
          <Field label={t.ofStarts} value={f.startsOn} onChangeText={v => setF({ ...f, startsOn: v })} maxLength={10} testID="offer-starts" />
          <Field label={t.ofEndsOn} value={f.endsOn} onChangeText={v => setF({ ...f, endsOn: v })} maxLength={10} testID="offer-ends" />
          <Field label={t.ofTotal} value={f.totalLimit} onChangeText={v => setF({ ...f, totalLimit: v.replace(/\D/g, '') })} keyboardType="number-pad" maxLength={6} testID="offer-total" />
          <Field label={t.ofPer} value={f.perMemberLimit} onChangeText={v => setF({ ...f, perMemberLimit: v.replace(/\D/g, '') })} keyboardType="number-pad" maxLength={3} testID="offer-per" />
          <Button title={t.ofPost} disabled={f.title.trim().length < 3 || f.details.trim().length < 10 || !datesOk} onPress={post} testID="offer-post" />
        </Card> : null}
      </> : null}
    </Screen>
  );
}

export default withMember(Offers, true);
