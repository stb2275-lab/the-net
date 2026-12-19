import React, { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { PageIntro } from '../../src/components/pageintro';
import { Screen, P, Chip, Row, ListItem, LoadState, Card, Button, Field, Notice, H2 } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { day } from '../../src/lib/format';
import type { Business } from '../../src/lib/types';
import { MembersLine } from '../../src/components/membersline';
import { withMember } from '../../src/components/membergate';

type Ref = { id: string; number: string | number; party: 'referrer' | 'receiver'; stage: string; createdAt: string; from: { name: string; slug: string | null }; to: { name: string; slug: string | null }; prospectLabel: string | null; summary: string | null };

// Same stage order as the API (apps/api/src/routes/v1/referrals.ts STAGES). Stages move forward only; the receiving member moves them.
const STAGES = ['submitted', 'accepted', 'contact_established', 'opportunity_qualified', 'meeting_scheduled', 'proposal_submitted', 'contract_executed', 'payment_received', 'completed'];
const CLOSED = ['completed', 'declined', 'lost', 'withdrawn'];

function Referrals() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const [box, setBox] = useState<'all' | 'sent' | 'received'>('all');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  // A community directory (website /portal/referrals?tab=new&to=) opens the new referral with the business filled in.
  const p = useLocalSearchParams<{ to?: string; toName?: string }>();
  const [creating, setCreating] = useState(!!p.to);
  const [q, setQ] = useState(''); const [found, setFound] = useState<Business[] | null>(null);
  const [to, setTo] = useState<Business | null>(p.to && p.toName ? ({ id: p.to, name: p.toName } as Business) : null);
  const [label, setLabel] = useState(''); const [summary, setSummary] = useState('');
  const [declining, setDeclining] = useState<string | null>(null); const [reason, setReason] = useState('');
  const { data, error, loading, offline, reload } = useLoad(() => api<{ referrals: Ref[]; counts: { sent: number; received: number } }>(`/v1/referrals?businessId=${business!.id}&box=${box}`), [business?.id, box], `referrals-${business?.id}-${box}`);
  const act = (f: () => Promise<unknown>, ok: string) => async () => { setMsg(null); try { await f(); setMsg({ tone: 'ok', text: ok }); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } };
  const stage = (r: Ref, s: string, extra: Record<string, string> = {}) => act(() => api(`/v1/referrals/${r.id}/stage`, { body: { stage: s, ...extra } }), t.referralUpdated);
  const search = async () => { setFound((await api<{ businesses: Business[] }>(`/v1/businesses?limit=8&q=${encodeURIComponent(q.trim())}`)).businesses.filter(b => b.id !== business?.id)); };
  const send = act(async () => {
    await api('/v1/referrals', { body: { fromBusinessId: business!.id, toBusinessId: to!.id, prospectLabel: label.trim(), summary: summary.trim(), prospectPermission: false, source: 'direct' } });
    setCreating(false); setTo(null); setFound(null); setQ(''); setLabel(''); setSummary('');
  }, t.referralSent);
  return (
    <Screen testID="referrals" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <PageIntro k="referrals" />
      <MembersLine />
      <Row style={{ marginBottom: 12 }}>
        <Chip label={t.feedAll} active={box === 'all'} onPress={() => setBox('all')} />
        <Chip label={`${t.sent}${data ? ' ' + data.counts.sent : ''}`} active={box === 'sent'} onPress={() => setBox('sent')} />
        <Chip label={`${t.received}${data ? ' ' + data.counts.received : ''}`} active={box === 'received'} onPress={() => setBox('received')} />
      </Row>
      {msg ? <Notice tone={msg.tone} testID="referral-result">{msg.text}</Notice> : null}
      {creating ? <Card testID="referral-new">
        <H2>{t.newReferral}</H2>
        {to ? <P testID="referral-to">{t.referTo}: {to.name}</P> : <>
          <Field label={t.findMember} value={q} onChangeText={setQ} onSubmitEditing={search} testID="referral-search" />
          <Button small kind="line" title={t.search} disabled={!q.trim()} onPress={search} testID="referral-search-go" />
          {found?.map(b => <ListItem key={b.id} testID="referral-pick" title={b.name} subtitle={b.city} onPress={() => setTo(b)} />)}
        </>}
        <Field label={t.prospectLabel} value={label} onChangeText={setLabel} maxLength={160} testID="referral-label" />
        <Field label={t.opportunity} value={summary} onChangeText={setSummary} multiline maxLength={2000} testID="referral-summary" />
        <P muted style={{ fontSize: 13 }}>{t.prospectPrivacy}</P>
        <Button title={t.sendReferral} disabled={!to || !label.trim() || summary.trim().length < 5} onPress={send} testID="referral-send" />
        <Button kind="line" title={t.cancel} onPress={() => setCreating(false)} />
      </Card> : <Button title={t.newReferral} onPress={() => setCreating(true)} testID="referral-new-open" />}
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data && !data.referrals.length ? <P muted>{t.noReferrals}</P> : null}
      {data?.referrals.map(r => {
        const i = STAGES.indexOf(r.stage); const next = i >= 1 && i < STAGES.length - 1 ? STAGES[i + 1] : null; const open = !CLOSED.includes(r.stage);
        return <Card key={r.id} testID="referral-row">
          <ListItem title={`#${r.number} · ${r.party === 'referrer' ? r.to.name : r.from.name}`}
            subtitle={[`${t.stage}: ${r.stage.replace(/_/g, ' ')}`, r.prospectLabel, day(r.createdAt, locale)].filter(Boolean).join(' · ')}
            onPress={() => { const slug = r.party === 'referrer' ? r.to.slug : r.from.slug; if (slug) router.push(`/m/${slug}`); }} />
          {r.summary ? <P style={{ fontSize: 14 }}>{r.summary}</P> : null}
          {open && r.party === 'receiver' ? <Row>
            {r.stage === 'submitted' ? <>
              <Button small title={t.accept} onPress={stage(r, 'accepted')} testID="referral-accept" />
              <Button small kind="line" title={t.decline} onPress={() => { setDeclining(r.id); setReason(''); }} testID="referral-decline" />
            </> : <>
              {next ? <Button small title={`${t.moveTo} ${next.replace(/_/g, ' ')}`} onPress={stage(r, next)} testID="referral-next" /> : null}
              <Button small kind="line" title={t.markLost} onPress={stage(r, 'lost')} testID="referral-lost" />
            </>}
          </Row> : null}
          {declining === r.id ? <>
            <Field label={t.declineReason} value={reason} onChangeText={setReason} maxLength={500} testID="referral-decline-reason" />
            <Button small kind="danger" title={t.decline} disabled={!reason.trim()} onPress={async () => { await stage(r, 'declined', { declineReason: reason.trim() })(); setDeclining(null); }} testID="referral-decline-confirm" />
          </> : null}
          {open && r.party === 'referrer' ? <Button small kind="line" title={t.withdraw} onPress={stage(r, 'withdrawn')} testID="referral-withdraw" /> : null}
        </Card>;
      })}
    </Screen>
  );
}

export default withMember(Referrals, true);
