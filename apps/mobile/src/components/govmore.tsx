import React, { useState } from 'react';
import { Linking, View } from 'react-native';
import { P, H2, Chip, Row, LoadState, Card, Button, Field, Eyebrow } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';
import { money, day, monthLabel } from '../lib/format';
import { useSession } from '../lib/session';
import { DateTimeField } from './datetimefield';

// The rest of the website's /portal/governance for members: credentials, government affairs, group buying and sponsored placements.
// Review queues, tracking items, supplier offers and placement review stay with the administrators on the website.
export type Msg = { tone: 'ok' | 'error'; text: string } | null;
type SetMsg = (m: Msg) => void;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const HTTPS = /^https:\/\/\S+$/;

function useAct(setMsg: SetMsg, reload: () => void) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const run = async (path: string, opts: { method?: string; body?: object }, after?: () => void) => {
    setMsg(null); setBusy(true);
    try { await api(path, opts); after?.(); setMsg({ tone: 'ok', text: t.gvDone }); reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
    finally { setBusy(false); }
  };
  return { busy, run };
}

type Cred = { id: string; business: string; kind: string; issuer: string; jurisdiction: string | null; scope: string | null; numberLast4: string | null; expiresOn: string | null; validUntil: string | null;
  status: string; recordedStatus: string; verifyUrl: string | null; reviewNote: string | null; reviewMethod: string | null; hasEvidence: boolean; canManage: boolean };
type BizReq = { id: string; business: string; legalName: string; status: string; reviewNote: string | null; identityCurrent: boolean; registrationCurrent: boolean; identityIssuer: string; identityMethod: string;
  registrationIssuer: string; registrationJurisdiction: string; registrationScope: string };
const IDENTITY = 'Representative identity';
/** The API's credential kinds in order (apps/api/src/lib/verification.ts), named by gvCredKind_<index>. */
export const CRED_KINDS = ['Business license', 'Contractor license', 'Professional license', 'General liability insurance', 'Workers compensation insurance', 'Bond', 'Certification', 'Company registration', IDENTITY];
export const credKindLabel = (t: unknown, k: string) => (t as Record<string, string>)[`gvCredKind_${CRED_KINDS.indexOf(k)}`] ?? k;

// Website RR-211 (V30 0065): the verification center on Governance, Credentials, member side. A credential is the member's own statement
// until someone outside the business checks it and names how; the owner asks for a representative identity check (in person or on a video
// call, no ID numbers or pictures); business verification needs a current identity check and a current company registration.
// The review queues stay with THE NET reviewers on the website office.
export function CredentialsTab({ setMsg }: { setMsg: SetMsg }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { business } = useSession();
  const manages = !!business && ['owner', 'manager'].includes(business.role); const owner = business?.role === 'owner';
  const { data, error, loading, reload } = useLoad(async () => {
    if (!business || !manages) return null;
    const [c, ev, rq] = await Promise.all([api<{ kinds: string[]; credentials: Cred[] }>(`/v1/governance/credentials?businessId=${business.id}`),
      api<{ assets: { id: string; name: string }[] }>(`/v1/governance/credentials/evidence-options?businessId=${business.id}`),
      api<{ business: { status: string; expires: string | null; renewFrom?: string | null; canAsk?: boolean } | null; requests: BizReq[] }>(`/v1/governance/business-verification?businessId=${business.id}`)]);
    return { ...c, assets: ev.assets, verification: rq };
  }, [business?.id, manages], `gov-cred-${business?.id ?? ''}`);
  const { busy, run } = useAct(setMsg, reload);
  const blank = { kind: '', issuer: '', jurisdiction: '', scope: '', number: '', expiresOn: '', verifyUrl: '', evidenceMediaId: '', showOnProfile: false };
  const [f, setF] = useState(blank);
  const [idf, setIdf] = useState({ issuer: '', jurisdiction: '', scope: '' });
  const [pickId, setPickId] = useState(''); const [pickReg, setPickReg] = useState(''); const [attest, setAttest] = useState(false);
  const [full, setFull] = useState<Record<string, string>>({});
  if (!business) return <P muted testID="cred-no-business">{t.gvAddBusinessFirst}</P>;
  if (!manages) return <><P muted style={{ fontSize: 13 }} testID="vc-intro">{t.vcIntro}</P><P testID="vc-no-manage">{t.vcOwnersOnly}</P></>;
  if (loading || error || !data) return <LoadState loading={loading} error={error} onRetry={reload} hasData={false} />;
  const kindLabel = (k: string) => credKindLabel(t, k);
  const say = (s: string) => tx[`vcSt_${s}`] ?? s;
  const method = (m: string) => tx[`vcM_${m}`] ?? m;
  const valid = !!f.kind && f.issuer.trim().length >= 2 && f.jurisdiction.trim().length >= 2 && f.scope.trim().length >= 2 && (!f.number.trim() || f.number.trim().length >= 2) && (!f.expiresOn || DATE.test(f.expiresOn)) && (!f.verifyUrl || HTTPS.test(f.verifyUrl));
  const send = () => run('/v1/governance/credentials', { body: { businessId: business.id, kind: f.kind, issuer: f.issuer.trim(), jurisdiction: f.jurisdiction.trim(), scope: f.scope.trim(), number: f.number.trim() || undefined,
    expiresOn: f.expiresOn || undefined, verifyUrl: f.verifyUrl.trim() || undefined, evidenceMediaId: f.evidenceMediaId || undefined, showOnProfile: f.showOnProfile } }, () => setF(blank));
  const askId = () => run('/v1/governance/credentials', { body: { businessId: business.id, kind: IDENTITY, issuer: idf.issuer.trim(), jurisdiction: idf.jurisdiction.trim(), scope: idf.scope.trim(), showOnProfile: false } }, () => setIdf({ issuer: '', jurisdiction: '', scope: '' }));
  const showNumber = async (c: Cred) => {
    if (full[c.id]) { setFull(x => { const y = { ...x }; delete y[c.id]; return y; }); return; }
    try { const r = await api<{ number: string | null }>(`/v1/governance/credentials/${c.id}/number`); setFull(x => ({ ...x, [c.id]: r.number ?? t.vcNoNumber })); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const openEvidence = async (c: Cred) => {
    try { const r = await api<{ url: string }>(`/v1/governance/credentials/${c.id}/evidence`); const u = new URL(r.url); if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))) throw new Error(); Linking.openURL(u.toString()); }
    catch (e) { setMsg({ tone: 'error', text: e instanceof Error && !e.message ? t.vcUnsafe : errorText(e, t) }); }
  };
  const ids = data.credentials.filter(c => c.kind === IDENTITY && c.status === 'verified');
  const regs = data.credentials.filter(c => c.kind === 'Company registration' && c.status === 'verified');
  const v = data.verification;
  return (
    <>
      <P muted style={{ fontSize: 13 }} testID="vc-intro">{t.vcIntro}</P>
      <H2>{t.gvYourCreds}</H2>
      {data.credentials.length ? data.credentials.map(c => <Card key={c.id} testID="credential">
        <Eyebrow>{say(c.status)}</Eyebrow>
        <P style={{ fontWeight: '700' }}>{kindLabel(c.kind)}</P>
        <P muted style={{ fontSize: 13 }} testID="credential-issuer">{`${c.business}. ${c.issuer}${c.jurisdiction ? `, ${c.jurisdiction}` : ''}`}</P>
        {c.scope ? <P style={{ fontSize: 13 }} testID="credential-scope">{c.scope}</P> : null}
        {c.numberLast4 ? <P muted style={{ fontSize: 13 }} testID="credential-last4">{t.vcEnding.replace('{n}', c.numberLast4)}</P> : null}
        {c.expiresOn ? <P muted style={{ fontSize: 13 }} testID="credential-expiry">{t.vcExpiry.replace('{d}', c.expiresOn)}</P> : null}
        {c.validUntil && c.status === 'verified' ? <P muted style={{ fontSize: 13 }} testID="credential-valid">{t.vcGoodThrough.replace('{d}', c.validUntil)}</P> : null}
        {c.reviewMethod ? <P muted style={{ fontSize: 13 }} testID="credential-method">{t.vcHow.replace('{m}', method(c.reviewMethod))}</P> : null}
        {c.reviewNote ? <P style={{ fontSize: 13 }} testID="credential-note">{c.reviewNote}</P> : null}
        {c.verifyUrl ? <P style={{ fontSize: 13, textDecorationLine: 'underline' }} accessibilityRole="link" onPress={() => Linking.openURL(c.verifyUrl!)}>{t.vcLookup}</P> : null}
        {c.numberLast4 ? <Button small kind="line" title={full[c.id] ? t.vcHideNumber : t.vcShowNumber} onPress={() => showNumber(c)} testID="credential-number" /> : null}
        {full[c.id] ? <P testID="credential-full">{full[c.id]}</P> : null}
        {c.hasEvidence ? <Button small kind="line" title={t.vcEvidence} onPress={() => openEvidence(c)} testID="credential-evidence" /> : null}
        {['submitted', 'verified', 'expired'].includes(c.recordedStatus) ? <Row><Button small kind="line" title={t.vcWithdraw} busy={busy} onPress={() => run(`/v1/governance/credentials/${c.id}/withdraw`, { body: {} })} testID="credential-withdraw" /></Row> : null}
      </Card>) : <P muted testID="cred-none">{t.gvNoneOnFile}</P>}
      <Card testID="cred-form">
        <H2>{t.vcAdd}</H2>
        <P style={{ fontSize: 13, marginBottom: 4 }}>{t.gvType}</P>
        <Row style={{ marginBottom: 8 }}>{data.kinds.map((k, i) => k === IDENTITY ? null : <Chip key={k} label={kindLabel(k)} active={f.kind === k} onPress={() => setF({ ...f, kind: k })} testID={`cred-kind-${i}`} />)}</Row>
        <Field label={t.vcIssuer} value={f.issuer} onChangeText={v => setF({ ...f, issuer: v })} maxLength={160} testID="cred-issuer" />
        <Field label={t.vcWhere} value={f.jurisdiction} onChangeText={v => setF({ ...f, jurisdiction: v })} maxLength={160} testID="cred-jurisdiction" />
        <Field label={t.vcCovers} value={f.scope} onChangeText={v => setF({ ...f, scope: v })} maxLength={500} testID="cred-scope" />
        <Field label={t.vcNumber} value={f.number} onChangeText={v => setF({ ...f, number: v })} maxLength={80} autoCapitalize="none" testID="cred-number" />
        <DateTimeField mode="date" label={t.vcIssuerExpiry} value={f.expiresOn} onChange={v => setF({ ...f, expiresOn: v })} testID="cred-expires" />
        <Field label={t.vcLookupPage} value={f.verifyUrl} onChangeText={v => setF({ ...f, verifyUrl: v })} maxLength={500} autoCapitalize="none" keyboardType="url" placeholder="https://" testID="cred-url" />
        {data.assets.length ? <><P style={{ fontSize: 13, marginBottom: 4 }}>{t.vcScan}</P>
          <Row style={{ marginBottom: 8 }}>{data.assets.map(x => <Chip key={x.id} label={x.name} active={f.evidenceMediaId === x.id} onPress={() => setF({ ...f, evidenceMediaId: f.evidenceMediaId === x.id ? '' : x.id })} testID="cred-evidence" />)}</Row></> : null}
        <P testID="cred-show" accessibilityRole="checkbox" accessibilityState={{ checked: f.showOnProfile }} aria-checked={f.showOnProfile} onPress={() => setF({ ...f, showOnProfile: !f.showOnProfile })}>{f.showOnProfile ? '☑' : '☐'} {t.vcShow}</P>
        <P muted style={{ fontSize: 13 }}>{t.vcEncrypted}</P>
        <Button title={t.vcSend} busy={busy} disabled={!valid} onPress={send} testID="cred-send" />
      </Card>
      {owner ? <Card testID="identity-form">
        <H2>{t.vcAskId}</H2>
        <Field label={t.vcIdIssuer} value={idf.issuer} onChangeText={v => setIdf({ ...idf, issuer: v })} maxLength={160} testID="id-issuer" />
        <Field label={t.vcIdWhere} value={idf.jurisdiction} onChangeText={v => setIdf({ ...idf, jurisdiction: v })} maxLength={160} testID="id-jurisdiction" />
        <Field label={t.vcIdRole} value={idf.scope} onChangeText={v => setIdf({ ...idf, scope: v })} maxLength={500} testID="id-scope" />
        <P muted style={{ fontSize: 13 }}>{t.vcIdLine}</P>
        <Button title={t.vcAskId} busy={busy} disabled={idf.issuer.trim().length < 2 || idf.jurisdiction.trim().length < 2 || idf.scope.trim().length < 2} onPress={askId} testID="id-send" />
      </Card> : null}
      <Card testID="business-verification">
        <H2>{t.vcBizTitle}</H2>
        <Eyebrow>{say(v.business?.status ?? 'unverified')}</Eyebrow>
        {v.business?.expires ? <P style={{ fontSize: 13 }} testID="bv-through">{t.vcBizThrough.replace('{d}', v.business.expires)}</P> : null}
        {v.requests.map(r => <Card key={r.id} testID="business-verification-request">
          <Eyebrow>{say(r.status)}</Eyebrow>
          <P style={{ fontWeight: '700' }}>{r.business}</P>
          <P>{r.legalName}</P>
          <P style={{ fontSize: 13 }}>{`${t.vcBizId.replace('{s}', r.identityCurrent ? t.vcCurrent : t.vcNotCurrent)} ${r.identityIssuer}. ${method(r.identityMethod)}`}</P>
          <P style={{ fontSize: 13 }}>{`${t.vcBizReg.replace('{s}', r.registrationCurrent ? t.vcCurrent : t.vcNotCurrent)} ${r.registrationIssuer}, ${r.registrationJurisdiction}`}</P>
          <P style={{ fontSize: 13 }}>{r.registrationScope}</P>
          {r.reviewNote ? <P style={{ fontSize: 13 }}>{r.reviewNote}</P> : null}
          {r.status === 'submitted' && owner ? <Button small kind="line" title={t.vcBizWithdraw} busy={busy} onPress={() => run(`/v1/governance/business-verification/${r.id}/withdraw`, { body: {} })} testID="bv-withdraw" /> : null}
        </Card>)}
        {owner && v.business && v.business.canAsk === false ? <P muted style={{ fontSize: 13 }} testID="verification-renew-later">{t.vcRenewLater.replace('{d}', v.business.renewFrom ?? '')}</P> : null}
        {owner && v.business?.canAsk !== false && !v.requests.some(r => r.status === 'submitted') ? (ids.length && regs.length ? <>
          <P style={{ fontSize: 13, marginBottom: 4 }}>{t.vcPickId}</P>
          <Row style={{ marginBottom: 8 }}>{ids.map(c => <Chip key={c.id} label={t.vcThrough.replace('{i}', c.issuer).replace('{d}', c.validUntil ?? '')} active={pickId === c.id} onPress={() => setPickId(c.id)} testID="bv-identity" />)}</Row>
          <P style={{ fontSize: 13, marginBottom: 4 }}>{t.vcPickReg}</P>
          <Row style={{ marginBottom: 8 }}>{regs.map(c => <Chip key={c.id} label={t.vcThrough.replace('{i}', c.issuer).replace('{d}', c.validUntil ?? '')} active={pickReg === c.id} onPress={() => setPickReg(c.id)} testID="bv-registration" />)}</Row>
          <P testID="bv-attest" accessibilityRole="checkbox" accessibilityState={{ checked: attest }} aria-checked={attest} onPress={() => setAttest(x => !x)}>{attest ? '☑' : '☐'} {t.vcAttest}</P>
          <Button title={t.vcBizAsk} busy={busy} disabled={!pickId || !pickReg || !attest} onPress={() => run('/v1/governance/business-verification', { body: { businessId: business.id, identityCredentialId: pickId, registrationCredentialId: pickReg, attest: true } }, () => { setPickId(''); setPickReg(''); setAttest(false); })} testID="bv-send" />
        </> : <P muted testID="bv-first">{t.vcBizFirst}</P>) : null}
      </Card>
    </>
  );
}

type Policy = { id: string; jurisdiction: string; ident: string; title: string; stage: string; officialUrl: string; summary: string; topics: string[]; meetingOn: string | null; commentClosesOn: string | null; checkedAt: string; position: string | null; positionStatus: string };

export function PolicyTab({ setMsg }: { setMsg: SetMsg }) {
  const { t, locale } = useI18n();
  const { data, error, loading, reload } = useLoad(() => api<{ following: string[]; items: Policy[] }>('/v1/governance/policy'), [], 'gov-policy');
  const { busy, run } = useAct(setMsg, reload);
  const [topics, setTopics] = useState<string | null>(null);
  if (loading || error || !data) return <LoadState loading={loading} error={error} onRetry={reload} hasData={false} />;
  const text = topics ?? data.following.join(', ');
  const list = text.split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
  const okTopics = list.length <= 20 && list.every(x => x.length >= 2 && x.length <= 40);
  return (
    <>
      <Card testID="policy-follow">
        <H2>{t.gvTopicsIFollow}</H2>
        <Field label={t.gvTopicsComma} value={text} onChangeText={setTopics} maxLength={900} autoCapitalize="none" testID="policy-topics" />
        <P muted style={{ fontSize: 13 }}>{t.gvTopicsNote}</P>
        <Button small kind="line" title={t.gvSave} busy={busy} disabled={!okTopics} onPress={() => run('/v1/governance/policy/follow', { method: 'PUT', body: { topics: list } }, () => setTopics(null))} testID="policy-follow-save" />
      </Card>
      {data.items.length ? data.items.map(p => <Card key={p.id} testID="policy-item">
        <Eyebrow>{`${p.jurisdiction} · ${p.stage}`}</Eyebrow>
        <P style={{ fontWeight: '700' }}>{`${p.ident} ${p.title}`}</P>
        <P muted style={{ fontSize: 13 }}>{[`${t.gvChecked} ${day(p.checkedAt, locale)}`, p.meetingOn ? `${t.gvMeetingOn} ${p.meetingOn}` : '', p.commentClosesOn ? `${t.gvCommentsClose} ${p.commentClosesOn}` : ''].filter(Boolean).join(' · ')}</P>
        <P style={{ fontSize: 14 }}>{p.summary}</P>
        {p.topics.length ? <P muted style={{ fontSize: 13 }}>{p.topics.join(' · ')}</P> : null}
        {p.position ? <P style={{ fontSize: 14 }} testID="policy-position">{`${t.gvPosition}: ${p.position}`}</P> : null}
        <P style={{ fontSize: 13 }} accessibilityRole="link" onPress={() => Linking.openURL(p.officialUrl)} testID="policy-link">{t.gvOfficialRecord}</P>
      </Card>) : <P muted testID="policy-none">{t.gvNoPolicy}</P>}
    </>
  );
}

type Offer = { id: string; supplier: string; unitPriceCents: number; minQty: number; deliveryTerms: string; validUntil: string | null };
type GroupBuy = { id: string; title: string; item: string; unit: string; details: string | null; interestClosesOn: string | null; status: string; publishedTotal: number | null; finalOfferId: string | null; offers: Offer[];
  mine: { qty: number; note: string | null; accepted_final: boolean | null } | null };

export function GroupBuyTab({ setMsg }: { setMsg: SetMsg }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { business } = useSession();
  const { data, error, loading, reload } = useLoad(() => api<{ groupBuys: GroupBuy[] }>(`/v1/governance/group-buys${business ? `?businessId=${business.id}` : ''}`).then(r => r.groupBuys), [business?.id], `gov-gb-${business?.id ?? ''}`);
  const { busy, run } = useAct(setMsg, reload);
  const [form, setForm] = useState<Record<string, { qty: string; note: string }>>({});
  if (loading || error || !data) return <LoadState loading={loading} error={error} onRetry={reload} hasData={false} />;
  return (
    <>
      <P muted style={{ fontSize: 13 }}>{t.gvGroupBuyNote}</P>
      {data.length ? data.map(g => {
        const fin = g.offers.find(o => o.id === g.finalOfferId);
        const v = form[g.id] ?? { qty: g.mine ? String(g.mine.qty) : '', note: g.mine?.note ?? '' };
        const setV = (x: Partial<typeof v>) => setForm(s => ({ ...s, [g.id]: { ...v, ...x } }));
        const qty = /^\d{1,7}$/.test(v.qty.trim()) ? Number(v.qty.trim()) : null;
        return <Card key={g.id} testID="group-buy">
          <Eyebrow>{tx[`gvGbSt_${g.status}`] ?? g.status}</Eyebrow>
          <P style={{ fontWeight: '700' }}>{g.title}</P>
          <P muted style={{ fontSize: 13 }}>{[`${g.item} · ${t.gvPer} ${g.unit}`, g.interestClosesOn ? `${t.gvInterestCloses} ${g.interestClosesOn}` : '', g.publishedTotal != null ? `${g.publishedTotal} ${g.unit} ${t.gvCommitted}` : ''].filter(Boolean).join(' · ')}</P>
          {g.details ? <P style={{ fontSize: 14 }}>{g.details}</P> : null}
          {g.offers.map(o => <P key={o.id} style={{ fontSize: 13 }} testID={o.id === g.finalOfferId ? 'gb-final-offer' : 'gb-offer'}>{`${o.supplier}: ${money(o.unitPriceCents, locale)} ${t.gvPer} ${g.unit}, ${t.gvMinimum} ${o.minQty} · ${o.deliveryTerms}${o.id === g.finalOfferId ? ` · ${t.gvFinal}` : ''}`}</P>)}
          {g.mine ? <P style={{ fontSize: 13 }} testID="gb-mine">{`${t.gvMyInterest}: ${g.mine.qty} ${g.unit}${g.mine.accepted_final === true ? ` · ${t.gvAccepted}` : g.mine.accepted_final === false ? ` · ${t.gvDeclined}` : ''}`}</P> : null}
          {business && g.status === 'open' ? <>
            <Field label={`${t.gvQtyIn} ${g.unit}`} value={v.qty} onChangeText={x => setV({ qty: x })} maxLength={7} keyboardType="number-pad" testID="gb-qty" />
            <Field label={t.gvNoteLabel} value={v.note} onChangeText={x => setV({ note: x })} maxLength={500} testID="gb-note" />
            <Button small kind="line" title={t.gvSaveInterest} busy={busy} disabled={qty == null} onPress={() => run(`/v1/governance/group-buys/${g.id}/interest`, { method: 'PUT', body: { businessId: business.id, qty, note: v.note.trim() || undefined } }, () => setForm(s => { const n = { ...s }; delete n[g.id]; return n; }))} testID="gb-save" />
          </> : null}
          {business && fin && g.status === 'offer_chosen' && g.mine && g.mine.accepted_final == null ? <Row>
            <Button small title={t.gvAcceptFinal} busy={busy} onPress={() => run(`/v1/governance/group-buys/${g.id}/accept`, { body: { businessId: business.id, accept: true } })} testID="gb-accept" />
            <Button small kind="line" title={t.gvDecline} busy={busy} onPress={() => run(`/v1/governance/group-buys/${g.id}/accept`, { body: { businessId: business.id, accept: false } })} testID="gb-decline" />
          </Row> : null}
        </Card>;
      }) : <P muted testID="gb-none">{t.gvNoGroupBuys}</P>}
    </>
  );
}

const SLOTS = ['home', 'feed', 'events', 'directory_footer', 'newsletter', 'spotlight', 'communities', 'products'] as const;
type Ad = { id: string; sponsor: string; businessId: string | null; slot: string; headline: string; body: string | null; targetUrl: string; startsOn: string; endsOn: string; exclusive: boolean; status: string; reviewNote: string | null; clicks: number };

type Results = { placements: { id: string; headline: string; slot: string; status: string; startsOn: string; endsOn: string; impressions: number; clicks: number; clickRatePct: number | null; inquiries: number; conversions: number; conversionValueCents: number }[];
  totals: { impressions: number; clicks: number; inquiries: number; conversions: number; conversionValueCents: number }; definitions: Record<string, string> };

// Website RR-127 (S25-0346): results of the business's placements: seen, clicks, questions asked through them and won CRM deals.
function AdResults({ biz }: { biz: string }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { data } = useLoad(() => api<Results>(`/v1/governance/ads/analytics?businessId=${biz}`).catch(() => null), [biz]);
  if (!data?.placements.length) return null;
  const T = data.totals;
  return <Card testID="sponsor-analytics">
    <H2>{t.saTitle}</H2>
    <P testID="sponsor-totals">{`${t.saSeen} ${T.impressions} · ${t.saClicks} ${T.clicks} · ${t.saQuestions} ${T.inquiries} · ${t.saWon} ${T.conversions} · ${money(T.conversionValueCents, locale)}`}</P>
    {data.placements.map(p => <View key={p.id} testID="sponsor-result" style={{ marginTop: 8 }}>
      <P style={{ fontWeight: '700' }}>{`${p.headline} · ${tx[`gvSlot_${p.slot}`] ?? p.slot}`}</P>
      <P muted style={{ fontSize: 13 }}>{`${p.startsOn} ${t.gvTo} ${p.endsOn} · ${tx[`gvAdSt_${p.status}`] ?? p.status}`}</P>
      <P style={{ fontSize: 13 }}>{`${p.impressions} ${t.saSeenL} · ${p.clicks} ${t.gvClicks}${p.clickRatePct != null ? ` (${p.clickRatePct}%)` : ''} · ${p.inquiries} ${t.saQuestionsL} · ${p.conversions} ${t.saWonL}${p.conversionValueCents ? `, ${money(p.conversionValueCents, locale)}` : ''}`}</P>
    </View>)}
    {Object.values(data.definitions).map(d => <P key={d} muted style={{ fontSize: 12, marginTop: 4 }}>{d}</P>)}
  </Card>;
}

type MonthRep = { business: { id: string; name: string }; month: string; from: string; to: string; months: string[]; partial: boolean;
  totals: { impressions: number; clicks: number; inquiries: number; sponsorPageVisits: number; sponsorPageQuestions: number; memberPageVisits: number; productViews: number; productInquiries: number; conversions: number; conversionValueCents: number };
  placements: Results['placements']; definitions: Record<string, string>;
  program?: Program; priorMonth?: { month: string; totals: MonthRep['totals']; program: Program }; yearToDate?: { from: string; to: string; totals: MonthRep['totals']; program: Program } };
type Program = { offersClaimed: number; sponsoredEvents: number; eventRegistrations: number; eventCheckIns: number; introductionsProposed: number; acceptedIntroductions: number;
  memberReportedCents: number | null; deliverablesDone: number; deliverablesTotal: number };
type Col = { totals: MonthRep['totals']; program: Program };

// Website RR-193: this month next to the month before and the year to date, with the program measures from the sponsor plan.
function ProgramTable({ r }: { r: MonthRep }) {
  const { t, locale } = useI18n();
  if (!r.program || !r.priorMonth || !r.yearToDate) return null;
  const cols: Col[] = [{ totals: r.totals, program: r.program }, r.priorMonth, r.yearToDate];
  const heads = [monthLabel(r.month, locale), monthLabel(r.priorMonth.month, locale), t.sprYtd];
  const rows: [string, (x: Col) => string][] = [[t.smrSeen, x => String(x.totals.impressions)], [t.smrClicks, x => String(x.totals.clicks)], [t.smrPlacementQs, x => String(x.totals.inquiries)],
    [t.smrSponsorVisits, x => String(x.totals.sponsorPageVisits)], [t.sprOffers, x => String(x.program.offersClaimed)], [t.sprEvents, x => String(x.program.sponsoredEvents)],
    [t.sprSignups, x => String(x.program.eventRegistrations)], [t.sprCheckins, x => String(x.program.eventCheckIns)], [t.sprProposed, x => String(x.program.introductionsProposed)],
    [t.sprAccepted, x => String(x.program.acceptedIntroductions)], [t.sprReported, x => x.program.memberReportedCents == null ? t.sprWait : money(x.program.memberReportedCents, locale)],
    [t.sprDeliv, x => t.sprOf.replace('{a}', String(x.program.deliverablesDone)).replace('{b}', String(x.program.deliverablesTotal))]];
  return <View testID="sponsor-program-results" style={{ marginVertical: 10 }}>
    {rows.map(([l, f]) => <View key={l} testID="spr-row" style={{ marginBottom: 6 }}>
      <P style={{ fontWeight: '700', fontSize: 14 }}>{l}</P>
      <P style={{ fontSize: 13 }} testID="spr-values">{cols.map((c, i) => `${heads[i]}: ${f(c)}`).join(' · ')}</P>
    </View>)}
  </View>;
}

// Website RR-145 (EIE-0467 and others): one Central month of the business's sponsor results, any of the last 12 months (GET /v1/governance/ads/report).
function MonthReport({ biz }: { biz: string }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const [month, setMonth] = useState<string | null>(null);
  const { data, error } = useLoad(() => api<MonthRep>(`/v1/governance/ads/report?businessId=${biz}${month ? `&month=${month}` : ''}`), [biz, month]);
  if (error) return null;
  if (!data) return null;
  const T = data.totals;
  const figs: [string, string][] = [[t.smrSeen, String(T.impressions)], [t.smrClicks, String(T.clicks)], [t.smrPlacementQs, String(T.inquiries)], [t.smrSponsorVisits, String(T.sponsorPageVisits)],
    [t.smrSponsorQs, String(T.sponsorPageQuestions)], [t.smrMemberVisits, String(T.memberPageVisits)], [t.smrProductViews, String(T.productViews)], [t.smrProductQs, String(T.productInquiries)],
    [t.smrWon, `${T.conversions} · ${money(T.conversionValueCents, locale)}`]];
  return <Card testID="sponsor-month-report">
    <H2>{t.smrTitle.replace('{name}', data.business.name)}</H2>
    <Row style={{ marginBottom: 8 }}>{data.months.map(m => <Chip key={m} label={monthLabel(m, locale)} active={data.month === m} onPress={() => setMonth(m)} testID={`smr-month-${m}`} />)}</Row>
    <P muted style={{ fontSize: 13 }} testID="smr-period">{`${monthLabel(data.month, locale)}, ${day(data.from, locale)} ${t.gvTo} ${day(data.to, locale)}${data.partial ? `, ${t.smrToDate}` : ''}.`}</P>
    {figs.map(([l, v]) => <P key={l} testID="smr-fig">{`${l}: ${v}`}</P>)}
    <ProgramTable r={data} />
    {data.placements.length ? data.placements.map(p => <View key={p.id} testID="smr-placement" style={{ marginTop: 8 }}>
      <P style={{ fontWeight: '700' }}>{`${p.headline} · ${tx[`gvSlot_${p.slot}`] ?? p.slot}`}</P>
      <P muted style={{ fontSize: 13 }}>{`${p.startsOn} ${t.gvTo} ${p.endsOn} · ${tx[`gvAdSt_${p.status}`] ?? p.status}`}</P>
      <P style={{ fontSize: 13 }}>{`${p.impressions} ${t.saSeenL} · ${p.clicks} ${t.gvClicks}${p.clickRatePct != null ? ` (${p.clickRatePct}%)` : ''} · ${p.inquiries} ${t.saQuestionsL} · ${p.conversions} ${t.saWonL}${p.conversionValueCents ? `, ${money(p.conversionValueCents, locale)}` : ''}`}</P>
    </View>) : <P muted testID="smr-none">{t.smrNone}</P>}
    {Object.values(data.definitions).map(d => <P key={d} muted style={{ fontSize: 12, marginTop: 4 }}>{d}</P>)}
  </Card>;
}

export function AdsTab({ setMsg }: { setMsg: SetMsg }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { business } = useSession();
  const { data, error, loading, reload } = useLoad(() => api<{ ads: Ad[] }>('/v1/governance/ads').then(r => r.ads), [], 'gov-ads');
  const { busy, run } = useAct(setMsg, reload);
  const blank = { sponsorName: '', slot: '' as string, headline: '', body: '', targetUrl: '', startsOn: '', endsOn: '', exclusive: false };
  const [f, setF] = useState(blank);
  if (!business) return <P muted testID="ads-no-business">{t.gvAddBusinessFirst}</P>;
  if (loading || error || !data) return <LoadState loading={loading} error={error} onRetry={reload} hasData={false} />;
  const mine = data.filter(a => a.businessId === business.id);
  const sponsor = f.sponsorName || business.name;
  const valid = sponsor.trim().length >= 2 && !!f.slot && f.headline.trim().length >= 3 && HTTPS.test(f.targetUrl.trim()) && DATE.test(f.startsOn) && DATE.test(f.endsOn) && f.endsOn >= f.startsOn;
  const send = () => run('/v1/governance/ads', { body: { sponsorName: sponsor.trim(), businessId: business.id, slot: f.slot, headline: f.headline.trim(), body: f.body.trim() || undefined, targetUrl: f.targetUrl.trim(), startsOn: f.startsOn, endsOn: f.endsOn, exclusive: f.exclusive } }, () => setF(blank));
  return (
    <>
      <AdResults key={business.id} biz={business.id} />
      {mine.length ? <MonthReport key={'m' + business.id} biz={business.id} /> : null}
      <H2>{t.gvMyPlacements}</H2>
      <P muted style={{ fontSize: 13 }}>{t.gvClicksNote}</P>
      {mine.length ? mine.map(a => <Card key={a.id} testID="placement">
        <Eyebrow>{`${tx[`gvAdSt_${a.status}`] ?? a.status} · ${tx[`gvSlot_${a.slot}`] ?? a.slot}`}</Eyebrow>
        <P style={{ fontWeight: '700' }}>{a.headline}</P>
        <P muted style={{ fontSize: 13 }}>{`${a.sponsor} · ${a.startsOn} ${t.gvTo} ${a.endsOn} · ${a.clicks} ${t.gvClicks}${a.exclusive ? ` · ${t.gvExclusive}` : ''}`}</P>
        {a.reviewNote ? <P style={{ fontSize: 13 }} testID="placement-note">{a.reviewNote}</P> : null}
      </Card>) : <P muted testID="placement-none">{t.gvNoPlacements}</P>}
      <Card testID="ad-form">
        <H2>{t.gvRequestPlacement}</H2>
        <Field label={t.gvSponsorName} value={sponsor} onChangeText={v => setF({ ...f, sponsorName: v })} maxLength={120} testID="ad-sponsor" />
        <P style={{ fontSize: 13, marginBottom: 4 }}>{t.gvWhereShows}</P>
        <Row style={{ marginBottom: 8 }}>{SLOTS.map(s => <Chip key={s} label={tx[`gvSlot_${s}`]!} active={f.slot === s} onPress={() => setF({ ...f, slot: s })} testID={`ad-slot-${s}`} />)}</Row>
        <Field label={t.gvHeadline} value={f.headline} onChangeText={v => setF({ ...f, headline: v })} maxLength={90} testID="ad-headline" />
        <Field label={t.gvAdBody} value={f.body} onChangeText={v => setF({ ...f, body: v })} maxLength={280} multiline testID="ad-body" />
        <Field label={t.gvLink} value={f.targetUrl} onChangeText={v => setF({ ...f, targetUrl: v })} maxLength={500} autoCapitalize="none" keyboardType="url" placeholder="https://" testID="ad-url" />
        <Field label={t.gvStartsOn} value={f.startsOn} onChangeText={v => setF({ ...f, startsOn: v })} maxLength={10} autoCapitalize="none" placeholder="2027-01-01" testID="ad-start" />
        <Field label={t.gvEndsOn} value={f.endsOn} onChangeText={v => setF({ ...f, endsOn: v })} maxLength={10} autoCapitalize="none" placeholder="2027-01-31" testID="ad-end" />
        <P testID="ad-exclusive" accessibilityRole="checkbox" accessibilityState={{ checked: f.exclusive }} aria-checked={f.exclusive} onPress={() => setF({ ...f, exclusive: !f.exclusive })}>{f.exclusive ? '☑' : '☐'} {t.gvExclusiveSlot}</P>
        <P muted style={{ fontSize: 13 }}>{t.gvAdReviewNote}</P>
        <Button title={t.gvSubmitForReview} busy={busy} disabled={!valid} onPress={send} testID="ad-send" />
      </Card>
    </>
  );
}
