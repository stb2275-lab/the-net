import React, { useState } from 'react';
import { Card, Chip, Row, Button, Field, Notice, P, H2, Eyebrow } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';
import { day, money } from '../lib/format';
import { useMembership } from './membership';

// The rest of the website's Settings, Membership tab (/portal/settings): the membership drive, Change your membership (cancel at period end,
// resume, membership type) for the business owner, and What your membership includes. Same API: /v1/membership/program, /access,
// /cancel, /resume, /choose-type. No payment is taken here.
type Plan = { id: string; name: string; nameEs: string | null; priceCents: number | null; interval: string | null; whoFor?: string | null };
type Program = { drive: { running: boolean; name: string; lastDay: string; amountOpen: boolean; priceCents: number | null; interval: string | null } | null; types: Plan[] };
type Access = { driveOn: boolean; tiersEnforced: boolean; inDrive: boolean; products: { key: string; label: string; allowed: boolean }[] };

export function MembershipMore({ biz, role, onChanged }: { biz: string; role: string; onChanged?: () => void }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const ms = useMembership(biz);
  const pg = useLoad(() => api<Program>('/v1/membership/program'), [], 'membership-program');
  const ac = useLoad(() => api<Access>(`/v1/membership/access?businessId=${biz}`), [biz], `membership-access-${biz}`);
  const [reason, setReason] = useState('');
  const [sure, setSure] = useState(false);
  const [plan, setPlan] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const m = ms.data; const p = pg.data; const a = ac.data;
  const owner = role === 'owner';
  const amt = (c: number | null, i: string | null) => c == null ? t.mbsAmountTbd : `${money(c, locale)} ${i === 'year' ? t.mbsPerYear : i === 'month' ? t.mbsPerMonth : t.mbsOneTime}`;
  const done = (f: () => Promise<unknown>, ok: string = t.mcSaved) => async () => {
    setMsg(null);
    try { await f(); setMsg({ tone: 'ok', text: ok }); setReason(''); setSure(false); ms.reload(); ac.reload(); onChanged?.(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const chosen = plan ?? (m?.plan as { id?: string } | null)?.id ?? null;
  return (
    <>
      {p?.drive?.running ? <Card dark testID="membership-drive">
        <Eyebrow light>{t.mdEyebrow}</Eyebrow>
        <H2 light>{p.drive.name}</H2>
        <P light>{`${t.mdBody.replace('{d}', day(p.drive.lastDay, locale))} ${p.drive.amountOpen ? t.mdAmountOpen : t.mdAmount.replace('{a}', amt(p.drive.priceCents, p.drive.interval))}`}</P>
        {a?.inDrive ? <P light style={{ fontWeight: '700' }} testID="membership-in-drive">{t.mdJoined}</P> : null}
      </Card> : null}
      <Card testID="membership-change">
        <H2>{t.mcTitle}</H2>
        {msg ? <Notice tone={msg.tone} testID="membership-change-msg">{msg.text}</Notice> : null}
        {!owner ? <P muted testID="membership-owner-only">{t.mcOwnerOnly}</P> : !m ? null : m.sponsorship ? <P style={{ fontSize: 14 }} testID="membership-sponsored-change">{t.mcSponsored}</P> : m.status === 'canceled' ? <P style={{ fontSize: 14 }} testID="membership-ended">{t.mcEnded}</P> : m.cancelAtPeriodEnd ? <>
          <P style={{ fontSize: 14 }}>{m.onCardSubscription ? t.mcResumeNoteCard : t.mcResumeNote}</P>
          <Button title={t.mcResume} onPress={done(() => api('/v1/membership/resume', { body: { businessId: biz } }), t.mcResumedOk)} testID="membership-resume" />
        </> : <>
          <P style={{ fontSize: 14 }}>{m.onCardSubscription ? t.mcCancelNoteCard : t.mcCancelNote}</P>
          <Field label={t.mcReason} value={reason} onChangeText={setReason} multiline maxLength={500} testID="membership-cancel-reason" />
          <Chip label={t.mcUnderstand} active={sure} onPress={() => setSure(!sure)} testID="membership-cancel-sure" />
          <Button kind="line" title={t.mcCancel} disabled={!sure}
            onPress={done(() => api('/v1/membership/cancel', { body: { businessId: biz, ...(reason.trim() ? { reason: reason.trim() } : {}) } }), t.mcCanceledOk)} testID="membership-cancel" />
        </>}
        {owner && m && m.onCardSubscription && !m.sponsorship ? <P style={{ fontSize: 14, marginTop: 12 }} testID="level-change-office">{t.mcLevelOffice}</P> : null}
        {owner && m && !m.onCardSubscription && !m.sponsorship && p?.types.length && !['canceled', 'suspended', 'expired'].includes(m.status) ? <>
          <Eyebrow>{t.mcTypeTitle}</Eyebrow>
          <Row style={{ marginBottom: 8 }}>{p.types.map(x => <Chip key={x.id} label={`${locale === 'es' && x.nameEs ? x.nameEs : x.name}, ${amt(x.priceCents, x.interval)}`} active={chosen === x.id}
            onPress={() => setPlan(x.id)} testID="membership-type" />)}</Row>
          {p.types.find(x => x.id === chosen)?.whoFor ? <P style={{ fontSize: 13 }} testID="membership-type-for">{t.mcFor.replace('{w}', p.types.find(x => x.id === chosen)!.whoFor!)}</P> : null}
          <P muted style={{ fontSize: 13 }}>{t.mcTypeNote}</P>
          <Button small kind="line" title={t.mcTypeSave} disabled={!chosen} onPress={done(() => api('/v1/membership/choose-type', { body: { businessId: biz, planId: chosen } }))} testID="membership-type-save" />
        </> : null}
      </Card>
      {a ? <Card testID="membership-includes">
        <H2>{t.miTitle}</H2>
        <P muted style={{ fontSize: 13 }}>{a.driveOn ? t.miDrive : !a.tiersEnforced ? t.miOpen : t.miType}</P>
        {a.products.map(x => <P key={x.key} style={{ fontSize: 14 }} testID="membership-product">{`${x.allowed ? t.miIncluded : t.miNot} · ${tx[`mprod_${x.key}`] ?? x.label}`}</P>)}
      </Card> : null}
    </>
  );
}
