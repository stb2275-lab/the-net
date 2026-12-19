import React, { useState } from 'react';
import { Linking } from 'react-native';
import { PageIntro } from '../../src/components/pageintro';
import { Screen, P, H2, LoadState, Card, Button, Field, Notice, Eyebrow, Row } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { errorText } from '../../src/lib/errors';
import { dateTime, monthLabel, money } from '../../src/lib/format';
import { router } from 'expo-router';
import { useSession } from '../../src/lib/session';
import { withMember } from '../../src/components/membergate';
import { ApiError } from '../../src/lib/api';

// Spotlight interviews, the same as the website's /portal/interviews (/v1/spotlight/interviews): a business asks to be interviewed for
// Spotlight of the Month, and nothing recorded is published until the owner gives consent.
type Interview = { id: string; preferredMonth: string; topics: string; status: string; scheduledAt: string | null; location: string | null; consented: boolean };
type Feature = { id: string; month: string; headline: string; videoUrl: string | null; business: { name: string } | null };
// Website RR-217 (V30 0040, 0052): the featured business reads its Spotlight before it runs, and the owner approves the exact headline and story
// (GET /v1/spotlight/features/mine, POST /v1/spotlight/features/:id/wording). THE NET schedules it only once the current revision is approved.
type MyFeature = { id: string; month: string; headline: string; story: string | null; status: string; revision: number; wordingApproved: boolean };
// Website RR-227: how each Spotlight that ran did (GET /v1/spotlight/features/results, owner or manager).
type Result = { id: string; month: string; headline: string; status: string; results: { views: number; views7: number; visitors: number; questions: number; questions7: number; wonDeals: number; wonValueCents: number } };
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

function Interviews() {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { business } = useSession();
  const owner = business?.role === 'owner';
  const manager = owner || business?.role === 'manager';
  const iv = useLoad(() => business ? api<{ interviews: Interview[] }>(`/v1/spotlight/interviews?businessId=${business.id}`).then(r => r.interviews) : Promise.resolve(null), [business?.id], 'iv-' + (business?.id ?? ''));
  const ft = useLoad(() => api<{ features: Feature[] }>('/v1/spotlight/features?limit=12').then(r => r.features), [], 'iv-features');
  const res = useLoad(() => business && manager ? api<{ features: Result[] }>(`/v1/spotlight/features/results?businessId=${business.id}`).then(r => r.features).catch(() => null) : Promise.resolve(null), [business?.id, manager], 'iv-results-' + (business?.id ?? ''));
  const my = useLoad(() => business && manager ? api<{ features: MyFeature[]; canApprove: boolean }>(`/v1/spotlight/features/mine?businessId=${business.id}`) : Promise.resolve(null), [business?.id, manager], 'iv-mine-' + (business?.id ?? ''));
  const word = async (f: MyFeature, approve: boolean) => {
    setMsg(null); setBusy(true);
    try { await api(`/v1/spotlight/features/${f.id}/wording`, { body: { revision: f.revision, approve } }); setMsg({ tone: 'ok', text: approve ? t.spwApprovedMsg : t.spwTakenBackMsg }); }
    catch (e) { setMsg({ tone: 'error', text: e instanceof ApiError && e.code && tx[`spwErr_${e.code}`] ? tx[`spwErr_${e.code}`]! : errorText(e, t) }); }
    finally { setBusy(false); my.reload(); }
  };
  const [month, setMonth] = useState(''); const [topics, setTopics] = useState('');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setMsg(null); setBusy(true);
    try { await fn(); after?.(); setMsg({ tone: 'ok', text: t.gvDone }); iv.reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  if (!business) return <Screen testID="interviews" edges={['bottom']}><P muted testID="iv-no-business">{t.ivAddBusiness}</P></Screen>;
  return (
    <Screen testID="interviews" refreshing={iv.loading} onRefresh={() => { iv.reload(); ft.reload(); my.reload(); }} edges={['bottom']}>
      <P muted style={{ fontSize: 13 }}>{t.ivNote}</P>
      <PageIntro k="interviews" />
      {msg ? <Notice tone={msg.tone} testID="iv-msg">{msg.text}</Notice> : null}
      <H2>{t.ivMine}</H2>
      {iv.loading || iv.error ? <LoadState loading={iv.loading} error={iv.error} onRetry={iv.reload} hasData={false} />
        : iv.data?.length ? iv.data.map(i => <Card key={i.id} testID="iv-request">
          <Eyebrow>{`${monthLabel(i.preferredMonth, locale)} · ${tx[`ivSt_${i.status}`] ?? i.status}${i.consented ? ` · ${t.ivConsentGiven}` : ''}`}</Eyebrow>
          <P muted style={{ fontSize: 13 }}>{`${i.scheduledAt ? `${t.ivScheduled} ${dateTime(i.scheduledAt, locale)}` : t.ivNotScheduled}${i.location ? ` · ${i.location}` : ''}`}</P>
          <P style={{ fontSize: 14 }}>{i.topics}</P>
          {owner ? <Row>
            {!i.consented && i.status === 'recorded' ? <Button small busy={busy} title={t.ivConsent} onPress={() => run(() => api(`/v1/spotlight/interviews/${i.id}`, { body: { action: 'consent' } }))} testID="iv-consent" /> : null}
            {i.status === 'requested' || i.status === 'scheduled' ? <Button small kind="line" busy={busy} title={t.ivCancel} onPress={() => run(() => api(`/v1/spotlight/interviews/${i.id}`, { body: { action: 'cancel' } }))} testID="iv-cancel" /> : null}
          </Row> : null}
        </Card>) : <P muted testID="iv-none">{t.ivNone}</P>}
      {my.data?.features.length ? <Card testID="my-spotlight">
        <H2>{t.spwTitle}</H2>
        <P muted style={{ fontSize: 13 }}>{t.spwLine}</P>
        {my.data.features.map(f => <Card key={f.id} testID="my-spotlight-item">
          <Eyebrow>{[monthLabel(f.month, locale), f.wordingApproved && ['draft', 'pending_approval'].includes(f.status) ? t.spwApprovedWait : tx[`spwSt_${f.status}`] ?? f.status].join(' · ')}</Eyebrow>
          <P style={{ fontWeight: '700' }} testID="my-spotlight-headline">{f.headline}</P>
          {f.story ? <P style={{ fontSize: 14 }} testID="my-spotlight-story">{f.story}</P> : null}
          {f.status === 'published' ? null : my.data!.canApprove
            ? <Button small kind={f.wordingApproved ? 'line' : undefined} busy={busy} title={f.wordingApproved ? t.spwTakeBack : t.spwApprove} onPress={() => word(f, !f.wordingApproved)} testID={f.wordingApproved ? 'spw-take-back' : 'spw-approve'} />
            : <P muted style={{ fontSize: 13 }} testID="spw-owner">{f.wordingApproved ? t.spwOwnerApproved : t.spwWaitOwner}</P>}
        </Card>)}
      </Card> : null}
      {res.data?.length ? <Card testID="spotlight-results">
        <H2>{t.srsTitle}</H2>
        <P muted style={{ fontSize: 13 }}>{t.srsLine}</P>
        {res.data.map(f => <Card key={f.id} testID="spotlight-result">
          <P style={{ fontWeight: '700' }}>{`${monthLabel(f.month, locale)}: ${f.headline}`}</P>
          <P style={{ fontSize: 14 }} testID="spotlight-result-figures">{[
            `${f.results.views === 1 ? t.srsVisit1 : t.srsVisits.replace('{n}', String(f.results.views))} ${t.srsLast7.replace('{n}', String(f.results.views7))}`,
            f.results.questions === 1 ? t.srsQuestion1 : t.srsQuestions.replace('{n}', String(f.results.questions)),
            (f.results.wonDeals === 1 ? t.srsDeal1 : t.srsDeals.replace('{n}', String(f.results.wonDeals))) + (f.results.wonDeals ? ` ${t.srsWorth.replace('{v}', money(f.results.wonValueCents, locale))}` : ''),
          ].join(' · ')}</P>
          <Button small kind="line" title={t.srsSeeQuestions} onPress={() => router.push('/business/inquiries?tab=pages')} testID="spotlight-result-questions" />
        </Card>)}
      </Card> : null}
      {manager ? <Card testID="iv-form">
        <H2>{t.ivRequest}</H2>
        <Field label={t.ivMonth} value={month} onChangeText={setMonth} maxLength={7} autoCapitalize="none" placeholder="2027-03" testID="iv-month" />
        <Field label={t.ivTopics} value={topics} onChangeText={setTopics} multiline maxLength={2000} testID="iv-topics" />
        <Button title={t.ivSend} busy={busy} disabled={!MONTH.test(month.trim()) || topics.trim().length < 5} onPress={() => run(() => api('/v1/spotlight/interviews', { body: { businessId: business.id, preferredMonth: month.trim(), topics: topics.trim() } }), () => { setMonth(''); setTopics(''); })} testID="iv-send" />
      </Card> : null}
      <H2>{t.ivPublished}</H2>
      {ft.loading || ft.error ? <LoadState loading={ft.loading} error={ft.error} onRetry={ft.reload} hasData={false} />
        : ft.data?.length ? ft.data.map(f => <Card key={f.id} testID="iv-feature">
          <P style={{ fontWeight: '700' }}>{f.headline}</P>
          <P muted style={{ fontSize: 13 }}>{[monthLabel(f.month, locale), f.business?.name].filter(Boolean).join(' · ')}</P>
          {f.videoUrl && /^https:\/\//.test(f.videoUrl) ? <P style={{ fontSize: 13 }} accessibilityRole="link" onPress={() => Linking.openURL(f.videoUrl!)}>{t.ivWatch}</P> : null}
        </Card>) : <P muted>{t.ivNoFeatures}</P>}
    </Screen>
  );
}

export default withMember(Interviews, false);
