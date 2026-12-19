import React, { useState } from 'react';
import { View, Linking } from 'react-native';
import { useLocalSearchParams, router } from 'expo-router';
import { Screen, P, H2, LoadState, Card, Button, Field, Notice, Chip, ListItem } from '../../src/components/ui';
import { api, authHeaders, url, ApiError } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { errorText } from '../../src/lib/errors';
import { money, day } from '../../src/lib/format';
import { useSession } from '../../src/lib/session';
import { saveBytes } from '../../src/lib/files';
import { statusMeaning } from '../../src/lib/statusmeaning';
import { SponsorVendors, SponsorVendorForm } from '../../src/components/sponsorvendors';
import { withMember } from '../../src/components/membergate';
import { MemberIntros, SponsorSide } from '../../src/components/sponsorrelations';
import { UnderwritingSide } from '../../src/components/underwriting';

// Becoming a sponsor of THE NET, the same steps as the website's /portal/sponsors: apply for a tier, open the agreement the network office
// uploads, sign it with full name and title, and after approval download the 501(c)(3) documents and accept the term agreement.
// THE NET writes no contract or tax text: every document is a PDF the network office uploads. Office work stays on the website.
type Tier = { id: string; name: string; priceCents: number | null; interval: string | null; benefits: string[] | null };
type AppRow = { id: string; tier: string; status: string; createdAt: string };
type Doc = { id: string; title: string; fileName: string; bytes: number; sha256: string };
type Application = { id: string; tier: string; status: string; signedAt: string | null; signedName: string | null; signedTitle: string | null; decisionNote: string | null; agreement: Doc | null; nonprofitDocuments: Doc[] };
type Agreement = { id: string; tier: string; startsOn: string; endsOn: string; amountCents: number; slot: string; exclusive: boolean; terms: string; status: string; acceptedAt: string | null; paidAt: string | null; renewalDue: boolean; applicationStatus: string; endReason: string | null; deliverables: { id: string; label: string; completedAt: string | null }[] };
const STEP_OF: Record<string, number> = { pending: 2, agreement_sent: 3, signed: 4, approved: 6, ended: 6, declined: 0 };
const OPEN = ['pending', 'agreement_sent', 'signed'];
const STRIPE = /^https:\/\/checkout\.stripe\.com\//;
const kb = (n: number) => n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`;

function Sponsorship() {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { me, business } = useSession();
  const p = useLocalSearchParams<{ app?: string }>();
  const manager = business?.role === 'owner' || business?.role === 'manager';
  const [vk, setVk] = useState(0);
  const base = useLoad(async () => {
    const [tiers, current, apps, pay] = await Promise.all([
      api<{ tiers: Tier[] }>('/v1/spotlight/sponsors/tiers').then(r => r.tiers),
      api<{ sponsors: { slug: string; name: string; tier: string }[] }>('/v1/spotlight/sponsors/current').then(r => r.sponsors),
      business ? api<{ applications: AppRow[] }>(`/v1/spotlight/sponsors/applications?businessId=${business.id}`).then(r => r.applications) : Promise.resolve([] as AppRow[]),
      api<{ mode: string }>('/v1/payments/status').then(r => r.mode).catch(() => 'off'),
    ]);
    return { tiers, current, apps, payMode: pay };
  }, [business?.id], 'sponsorship-' + (business?.id ?? ''));
  const apps = base.data?.apps ?? [];
  const open = apps.find(a => OPEN.includes(a.status));
  const focus = typeof p.app === 'string' && apps.some(a => a.id === p.app) ? p.app : (open ?? apps.find(a => a.status === 'approved'))?.id;
  const one = useLoad(() => focus ? api<{ application: Application }>(`/v1/sponsorship/applications/${focus}`).then(r => r.application) : Promise.resolve(null), [focus]);
  const [renewalDays, setRenewalDays] = useState(60);
  const hasTerms = !!business && manager && apps.some(a => a.status === 'approved' || a.status === 'ended');
  const ag = useLoad(() => hasTerms ? api<{ agreements: Agreement[]; renewalDays?: number }>(`/v1/spotlight/sponsors/agreements?businessId=${business!.id}`).then(r => { setRenewalDays(r.renewalDays ?? 60); return r.agreements; }) : Promise.resolve([] as Agreement[]), [business?.id, hasTerms]);

  const [tierId, setTierId] = useState<string | null>(null); const [note, setNote] = useState('');
  const [fullName, setFullName] = useState(me?.user.displayName ?? ''); const [title, setTitle] = useState(''); const [agree, setAgree] = useState(false);
  const [attest, setAttest] = useState<Record<string, boolean>>({});
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null); const [busy, setBusy] = useState<string | null>(null);
  const reloadAll = () => { base.reload(); one.reload(); ag.reload(); };
  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setMsg(null); setBusy(key);
    try { await fn(); setMsg({ tone: 'ok', text: ok }); reloadAll(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(null); }
  };
  const download = async (d: Doc) => {
    setMsg(null); setBusy(d.id);
    try {
      const r = await fetch(url(`/v1/sponsorship/documents/${d.id}/download`), { headers: await authHeaders() });
      if (!r.ok) throw new ApiError(r.status, 'download_failed', '');
      await saveBytes(d.fileName, new Uint8Array(await r.arrayBuffer()), 'application/pdf');
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(null); }
  };
  const pay = async (applicationId: string) => {
    setMsg(null); setBusy('pay');
    try {
      const r = await api<{ url: string }>('/v1/payments/checkout', { body: { purpose: 'sponsorship', applicationId }, timeoutMs: 30_000 });
      if (!STRIPE.test(r.url)) throw new Error(t.payNoCheckout);
      await Linking.openURL(r.url);
    } catch (e) { setMsg({ tone: 'error', text: e instanceof Error && e.message === t.payNoCheckout ? t.payNoCheckout : errorText(e, t) }); } finally { setBusy(null); }
  };

  const steps = (at: number) => (
    <View testID="sx-steps">
      {[1, 2, 3, 4, 5].map(n => {
        const state = at === 0 ? 'todo' : n < at ? 'done' : n === at ? 'now' : 'todo';
        return <View key={n} testID={`sx-step-${state}`} style={{ marginBottom: 8 }}>
          <P style={{ fontWeight: '700' }}>{`${state === 'done' ? '✓' : n}. ${tx[`sxStep${n}`]}${state === 'now' ? ` (${t.sxNow})` : ''}`}</P>
          <P muted style={{ fontSize: 13 }}>{tx[`sxStep${n}Note`]}</P>
        </View>;
      })}
    </View>
  );
  const docRow = (d: Doc, testID: string) => (
    <Card key={d.id} testID={testID}>
      <P style={{ fontWeight: '700' }}>{d.title}</P>
      <P muted style={{ fontSize: 13 }}>{`${d.fileName}, ${kb(d.bytes)}`}</P>
      <Button title={t.sxDownload} kind="line" busy={busy === d.id} onPress={() => download(d)} testID={`${testID}-open`} />
    </Card>
  );
  const a = one.data;
  const canSign = !!a && a.status === 'agreement_sent' && !!a.agreement && manager;
  const tiers = base.data?.tiers ?? [];
  return (
    <Screen testID="sponsorship" refreshing={base.loading} onRefresh={reloadAll} edges={['bottom']}>
      <P muted style={{ fontSize: 13 }}>{t.sxNote}</P>
      <P style={{ fontSize: 13 }} testID="sx-membership-included">{t.sxIncludes}</P>
      <LoadState loading={base.loading} error={base.error} offline={base.offline} onRetry={base.reload} hasData={!!base.data} />
      {msg ? <Notice tone={msg.tone} testID="sx-msg">{msg.text}</Notice> : null}
      {base.data ? <>
        {business ? <MemberIntros key={'mi' + business.id} businessId={business.id} /> : null}
        {a ? <Card testID="sx-application">
          <H2>{`${a.tier} ${t.sxSponsorship}`}</H2>
          <P testID="sx-status" style={{ fontWeight: '700' }}>{tx[`sxSt_${a.status}`] ?? a.status}</P>
          <P>{tx[`sxWait_${a.status}`] ?? ''}</P>
          {steps(STEP_OF[a.status] ?? 0)}
          {a.agreement ? <><H2>{t.sxAgreement}</H2>{docRow(a.agreement, 'sx-agreement')}</> : null}
          {canSign ? <View testID="sx-sign">
            <H2>{t.sxSignTitle}</H2>
            <Field label={t.sxFullName} value={fullName} onChangeText={setFullName} maxLength={120} testID="sx-fullname" />
            <Field label={t.sxYourTitle} value={title} onChangeText={setTitle} maxLength={120} testID="sx-title" />
            <P testID="sx-agree" accessibilityRole="checkbox" accessibilityState={{ checked: agree }} aria-checked={agree} onPress={() => setAgree(x => !x)}>{agree ? '☑' : '☐'} {t.sxAgree}</P>
            <Button title={t.sxSign} busy={busy === 'sign'} disabled={!agree || fullName.trim().length < 2 || title.trim().length < 2}
              onPress={() => run('sign', () => api(`/v1/sponsorship/applications/${a.id}/sign`, { body: { fullName: fullName.trim(), title: title.trim(), agreementSha256: a.agreement!.sha256, agree: true } }), t.sxSigned)} testID="sx-sign-send" />
          </View> : a.status === 'agreement_sent' && !manager ? <P muted>{t.sxSignWho}</P> : null}
          {a.signedAt ? <P muted style={{ fontSize: 13 }} testID="sx-signed-by">{t.sxSignedBy.replace('{name}', a.signedName ?? '').replace('{title}', a.signedTitle ?? '').replace('{date}', day(a.signedAt.slice(0, 10), locale))}</P> : null}
          {a.status === 'approved' || a.status === 'ended' ? <>
            <H2>{t.sxDocs}</H2>
            {a.nonprofitDocuments.length ? a.nonprofitDocuments.map(d => docRow(d, 'sx-npdoc')) : <P muted testID="sx-npdoc-none">{a.status === 'ended' ? t.sxDocsEnded : t.sxDocsNone}</P>}
          </> : null}
          {a.status === 'approved' && base.data.payMode === 'test' && manager ? <>
            <H2>{t.sxPayTitle}</H2>
            <Button title={t.sxPay} kind="line" busy={busy === 'pay'} onPress={() => pay(a.id)} testID="sx-pay" />
          </> : null}
          {a.decisionNote ? <P style={{ fontSize: 13 }} testID="sx-decision-note">{`${t.sxOfficeNote} ${a.decisionNote}`}</P> : null}
        </Card> : <Card testID="sx-how"><H2>{t.sxHow}</H2>{steps(business ? 1 : 0)}</Card>}

        {business && manager && tiers.length > 0 && !open ? <Card testID="sx-apply">
          <H2>{t.sxApplyTitle}</H2>
          <P muted style={{ fontSize: 13 }}>{t.sxApplyNote}</P>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 8 }}>
            {tiers.map(x => <Chip key={x.id} label={x.name} active={tierId === x.id} onPress={() => setTierId(x.id)} testID="sx-tier-pick" />)}
          </View>
          <Field label={t.sxMessage} value={note} onChangeText={setNote} multiline maxLength={2000} testID="sx-message" />
          <Button title={t.sxApply} busy={busy === 'apply'} disabled={!tierId}
            onPress={() => run('apply', () => api('/v1/spotlight/sponsors/applications', { body: { businessId: business.id, tierId, ...(note.trim() ? { message: note.trim() } : {}) } }).then(() => { setTierId(null); setNote(''); }), t.sxApplied)} testID="sx-apply-send" />
        </Card> : !business ? <Card><H2>{t.sxApplyTitle}</H2><P>{t.sxNeedBusiness}</P></Card> : business && !manager && !open ? <P muted>{t.sxApplyWho}</P> : null}

        <H2>{t.sxTiers}</H2>
        {tiers.length ? tiers.map(x => <Card key={x.id} testID="sx-tier">
          <P style={{ fontWeight: '700' }}>{x.name}</P>
          <P muted style={{ fontSize: 13 }}>{x.priceCents != null ? `${money(x.priceCents, locale)} ${t.sxPer} ${tx[`sxInt_${x.interval}`] ?? x.interval}` : t.sxPriceOffice}</P>
          {(x.benefits ?? []).length ? <P style={{ fontSize: 13 }}>{(x.benefits ?? []).join('. ')}</P> : null}
        </Card>) : <P muted>{t.sxNoTiers}</P>}

        {business && apps.some(x => x.status === 'approved' || x.status === 'ended') ? <SponsorSide key={'ss' + business.id} businessId={business.id} /> : null}
        {business ? <UnderwritingSide key={'uw' + business.id} businessId={business.id} /> : null}
        {hasTerms ? <>
          <H2>{t.sxTerms}</H2>
          {(() => { const live = apps.some(x => x.status === 'approved'); const list = ag.data ?? [];
            return <P style={{ fontWeight: '700' }} testID="sponsor-live-status">{live && list.length && !list.some(g => g.status === 'active') ? t.sxNotLiveTerms : live ? t.sxLive : t.sxNotLive}</P>; })()}
          <P muted style={{ fontSize: 13 }}>{t.sxTermsNote}</P>
          {ag.error ? <Notice tone="error">{errorText(ag.error, t)}</Notice> : null}
          {(ag.data ?? []).length ? (ag.data ?? []).map(g => <Card key={g.id} testID="sx-term">
            <P style={{ fontWeight: '700' }}>{`${g.tier}, ${tx[`sxAg_${g.status}`] ?? g.status}`}</P>
            {g.renewalDue ? <Notice tone="info" testID="sx-renewal">{t.sxRenewal.replace('{n}', String(renewalDays))}</Notice> : null}
            <P>{`${t.sxTotal} ${money(g.amountCents, locale)}`}</P>
            <P>{`${t.sxTerm} ${day(g.startsOn, locale)} ${t.gvTo} ${day(g.endsOn, locale)}`}</P>
            <P>{`${t.sxPlacement} ${tx[`sxSlot_${g.slot}`] ?? g.slot}${g.exclusive ? `, ${t.sxExclusive}` : ''}`}</P>
            <P>{`${t.sxPayRecord} ${g.amountCents === 0 ? t.sxNoPay : g.paidAt ? t.sxPaid : t.sxNotPaid}`}</P>
            <P style={{ fontWeight: '700' }}>{t.sxOffer}</P>
            <P testID="sx-term-text">{g.terms}</P>
            {g.acceptedAt ? <P muted style={{ fontSize: 13 }}>{`${t.sxAccepted} ${day(g.acceptedAt.slice(0, 10), locale)}`}</P> : null}
            {g.endReason ? <P style={{ fontSize: 13 }}>{`${t.sxClosed} ${g.endReason}`}</P> : null}
            <P style={{ fontWeight: '700' }}>{t.sxDeliverables}</P>
            {g.deliverables.map(d => <P key={d.id} testID="sx-deliverable">{`${d.label}: ${d.completedAt ? t.sxDone : t.sxPending}`}</P>)}
            {business?.role === 'owner' && g.status === 'offered' && g.applicationStatus === 'approved' ? <View testID="sx-respond">
              <P testID="sx-attest" accessibilityRole="checkbox" accessibilityState={{ checked: !!attest[g.id] }} aria-checked={!!attest[g.id]} onPress={() => setAttest(s => ({ ...s, [g.id]: !s[g.id] }))}>{attest[g.id] ? '☑' : '☐'} {t.sxAttest}</P>
              <Button title={t.sxAccept} busy={busy === 'acc' + g.id} disabled={!attest[g.id]} onPress={() => run('acc' + g.id, () => api(`/v1/spotlight/sponsors/agreements/${g.id}/respond`, { body: { decision: 'accept', attest: true } }), t.sxAcceptedMsg)} testID="sx-accept" />
              <Button title={t.sxDecline} kind="line" busy={busy === 'dec' + g.id} onPress={() => run('dec' + g.id, () => api(`/v1/spotlight/sponsors/agreements/${g.id}/respond`, { body: { decision: 'decline' } }), t.sxDeclinedMsg)} testID="sx-decline" />
            </View> : g.status === 'offered' && business?.role !== 'owner' ? <P muted>{t.sxOwnerOnly}</P> : null}
          </Card>) : <P muted testID="sx-no-terms">{apps.some(x => x.status === 'approved') ? t.sxNoTermsLive : t.sxNoTerms}</P>}
        </> : null}

        <H2>{t.sxYourApps}</H2>
        {apps.length ? apps.map(x => <Card key={x.id} testID="sx-app-row">
          <P style={{ fontWeight: '700' }}>{`${x.tier}, ${tx[`sxSt_${x.status}`] ?? x.status}`}</P>
          {statusMeaning(t, 'sponsor', x.status) ? <P muted style={{ fontSize: 13 }} testID="status-meaning">{statusMeaning(t, 'sponsor', x.status)}</P> : null}
          <P muted style={{ fontSize: 13 }}>{day(x.createdAt.slice(0, 10), locale)}</P>
          {x.id !== focus ? <Button title={t.sxOpen} kind="line" onPress={() => router.setParams({ app: x.id })} testID="sx-app-open" /> : null}
        </Card>) : <P muted>{t.sxNoApps}</P>}

        {business && manager ? <SponsorVendorForm businessId={business.id} onSaved={() => setVk(vk + 1)} /> : null}
        <SponsorVendors key={vk} />
        <P muted style={{ fontSize: 13, marginTop: 12 }}>{t.sxQuestions}</P>
        <Button title={t.discoverContact} kind="line" onPress={() => router.push('/contact')} testID="sx-contact" />
      </> : null}
    </Screen>
  );
}

// Website RR-223: sponsoring is open before dues are paid, and to someone with no business yet (they are told to sign up first).
export default withMember(Sponsorship, false, true);
