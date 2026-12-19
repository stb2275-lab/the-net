import React, { useState } from 'react';
import { Linking } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, P, H2, Chip, Row, LoadState, Card, Button, Field, Notice, Eyebrow } from '../../src/components/ui';
import { BizPicker, type Pick } from '../../src/components/bizpicker';
import { SaveButton } from '../../src/components/save';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { dateTime, day, money, parseDollars, zonedIso } from '../../src/lib/format';
import { MembersLine } from '../../src/components/membersline';
import { withMember } from '../../src/components/membergate';

type Party = { businessId: string; name: string; slug: string | null };
type O2o = { id: string; viewer: 'requester' | 'partner'; status: string; proposedTimes: string[]; scheduledAt: string | null; location: string | null; agenda: string | null; createdAt: string; requester: Party; partner: Party };
type Quote = { id: string; title: string; budgetCents: number | null; neededBy: string | null; status: string; responses: number; answered: boolean; from: Party; createdAt: string };
type Job = { id: string; title: string; kind: string; location: string | null; payText: string | null; description: string; applyUrl: string | null; applyEmail: string | null; status: string; business: { id: string; name: string; slug: string | null } };
type Disc = { id: string; category: string; title: string; body: string; author: string; replies: number; locked: boolean; lastReplyAt: string | null; createdAt: string };
type Res = { id: string; title: string; kind: string; category: string; url: string; description: string | null; source: string | null; owner: { id: string; name: string | null }; usageRights: string | null; version: string | null; reviewOn: string | null; reviewDue: boolean; mine: boolean };
type Ex = { id: string; kind: 'wanted' | 'barter'; title: string; status: string; responses: number; business: { id: string; name: string; slug: string | null } };
export type Tab = 'meetings' | 'quotes' | 'jobs' | 'discussions' | 'resources' | 'wanted' | 'barter';
export const TABS: Tab[] = ['meetings', 'quotes', 'jobs', 'discussions', 'resources', 'wanted', 'barter'];
const CATS = ['general', 'referrals', 'marketing', 'finance', 'operations', 'hiring', 'technology', 'legal', 'events', 'wins'] as const;
const RES_KINDS = ['guide', 'template', 'checklist', 'video', 'tool', 'article', 'official_source'] as const;
const RIGHTS = ['member_use', 'internal_only', 'public_domain', 'licensed', 'permission_on_file'] as const;
const JOB_KINDS = ['full_time', 'part_time', 'contract', 'internship', 'apprenticeship'] as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Business Exchange, the same records as the website's /portal/network tabs: One-to-ones, Quotes, Jobs, Discussions, Resources, Business Wanted and Bartering
// (/v1/network/one-to-ones, /quotes, /jobs, /discussions, /resources, /exchange).
function Network() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const tx = t as unknown as Record<string, string>;
  const p = useLocalSearchParams<{ tab?: string; to?: string; toName?: string }>();
  const biz = business?.id;
  const manage = business?.role === 'owner' || business?.role === 'manager';
  const [tab, setTab] = useState<Tab>(TABS.includes(p.tab as Tab) ? p.tab as Tab : 'meetings');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  // One-to-one request form
  const [partner, setPartner] = useState<Pick>(p.to && p.toName && tab === 'meetings' ? { id: p.to, name: p.toName } : null);
  const [slots, setSlots] = useState([{ d: '', h: '' }, { d: '', h: '' }, { d: '', h: '' }]);
  const [where, setWhere] = useState(''); const [agenda, setAgenda] = useState('');
  // Quote request form
  const [provider, setProvider] = useState<Pick>(null);
  const [qt, setQt] = useState({ title: '', details: '', budget: '', neededBy: '' });
  // Job form
  const [jb, setJb] = useState({ title: '', kind: 'full_time' as string, location: '', payText: '', description: '', applyUrl: '', applyEmail: '' });
  // Discussion, resource and exchange forms
  const [ds, setDs] = useState({ category: 'general' as string, title: '', body: '' });
  const [rs, setRs] = useState({ title: '', kind: 'guide' as string, category: '', url: '', description: '', source: '', usageRights: 'member_use' as string, version: '', reviewOn: '' });
  const [review, setReview] = useState<Record<string, string>>({});
  const [ex, setEx] = useState({ title: '', details: '', offering: '', seeking: '', value: '' });
  const { data, error, loading, offline, reload } = useLoad(async () => {
    if (tab === 'discussions') return { discussions: (await api<{ discussions: Disc[] }>('/v1/network/discussions')).discussions };
    if (tab === 'resources') return { resources: (await api<{ resources: Res[] }>('/v1/network/resources')).resources };
    if (tab === 'wanted' || tab === 'barter') return { posts: (await api<{ posts: Ex[] }>(`/v1/network/exchange?kind=${tab}`)).posts };
    if (tab === 'meetings') return { o2o: (await api<{ oneToOnes: O2o[] }>(`/v1/network/one-to-ones?businessId=${biz}`)).oneToOnes };
    if (tab === 'quotes') {
      const [mine, inc] = await Promise.all([api<{ quotes: Quote[] }>(`/v1/network/quotes?businessId=${biz}&box=mine`), api<{ quotes: Quote[] }>(`/v1/network/quotes?businessId=${biz}&box=incoming`)]);
      return { mine: mine.quotes, incoming: inc.quotes };
    }
    return { jobs: (await api<{ jobs: Job[] }>('/v1/network/jobs')).jobs };
  }, [biz, tab], `network-${biz}-${tab}`);
  if (!biz) return <Screen testID="network" edges={['bottom']}><Notice>{t.noBusiness}</Notice></Screen>;
  const run = (f: () => Promise<unknown>, ok = t.nwSaved) => async () => { setMsg(null); try { await f(); setMsg({ tone: 'ok', text: ok }); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } };
  const st = (s: string) => tx[`nwSt_${s}`] ?? s;
  const when = (x: string) => dateTime(x, locale);

  const times = slots.filter(x => x.d || x.h).map(x => zonedIso(x.d, x.h));
  const timesOk = times.length > 0 && times.every(x => x && new Date(x).getTime() > Date.now());
  const requestO2o = async () => {
    setMsg(null);
    if (!timesOk) { setMsg({ tone: 'error', text: t.nwTimeNeeded }); return; }
    try {
      await api('/v1/network/one-to-ones', { body: { businessId: biz, partnerBusinessId: partner!.id, proposedTimes: times, ...(where.trim() ? { location: where.trim() } : {}), ...(agenda.trim() ? { agenda: agenda.trim() } : {}) } });
      setPartner(null); setSlots([{ d: '', h: '' }, { d: '', h: '' }, { d: '', h: '' }]); setWhere(''); setAgenda(''); setMsg({ tone: 'ok', text: t.nwSaved }); reload();
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const askQuote = run(async () => {
    await api('/v1/network/quotes', { body: { businessId: biz, ...(provider ? { providerBusinessId: provider.id } : {}), title: qt.title.trim(), details: qt.details.trim(),
      ...(qt.budget.trim() ? { budgetCents: parseDollars(qt.budget) ?? 0 } : {}), ...(DATE.test(qt.neededBy) ? { neededBy: qt.neededBy } : {}) } });
    setProvider(null); setQt({ title: '', details: '', budget: '', neededBy: '' });
  });
  const postJob = run(async () => {
    await api('/v1/network/jobs', { body: { businessId: biz, title: jb.title.trim(), kind: jb.kind, description: jb.description.trim(),
      ...(jb.location.trim() ? { location: jb.location.trim() } : {}), ...(jb.payText.trim() ? { payText: jb.payText.trim() } : {}),
      ...(jb.applyUrl.trim() ? { applyUrl: jb.applyUrl.trim() } : {}), ...(jb.applyEmail.trim() ? { applyEmail: jb.applyEmail.trim() } : {}) } });
    setJb({ title: '', kind: 'full_time', location: '', payText: '', description: '', applyUrl: '', applyEmail: '' });
  });
  const startDiscussion = run(async () => {
    const r = await api<{ id: string }>('/v1/network/discussions', { body: { category: ds.category, title: ds.title.trim(), body: ds.body.trim(), businessId: biz } });
    setDs({ category: 'general', title: '', body: '' }); router.push(`/business/discussion/${r.id}`);
  });
  const shareResource = run(async () => {
    await api('/v1/network/resources', { body: { title: rs.title.trim(), kind: rs.kind, category: rs.category.trim(), url: rs.url.trim(), source: rs.source.trim(), usageRights: rs.usageRights, reviewOn: rs.reviewOn,
      ...(rs.description.trim() ? { description: rs.description.trim() } : {}), ...(rs.version.trim() ? { version: rs.version.trim() } : {}) } });
    setRs({ title: '', kind: 'guide', category: '', url: '', description: '', source: '', usageRights: 'member_use', version: '', reviewOn: '' });
  });
  const postExchange = run(async () => {
    await api('/v1/network/exchange', { body: { businessId: biz, kind: tab, title: ex.title.trim(), details: ex.details.trim(),
      ...(tab === 'barter' ? { offering: ex.offering.trim(), seeking: ex.seeking.trim() } : {}), ...(ex.value.trim() ? { estimatedValueCents: parseDollars(ex.value) ?? 0 } : {}) } });
    setEx({ title: '', details: '', offering: '', seeking: '', value: '' });
  });
  const o2oAct = (o: O2o, action: string, scheduledAt?: string) => run(() => api(`/v1/network/one-to-ones/${o.id}`, { body: { action, ...(scheduledAt ? { scheduledAt } : {}) } }));
  const quoteRow = (q: Quote) => <Card key={q.id} testID="quote-row" onPress={() => router.push(`/business/quote/${q.id}`)} label={q.title}>
    <Eyebrow>{st(q.status)}</Eyebrow>
    <P style={{ fontWeight: '700' }}>{q.title}</P>
    <P muted style={{ fontSize: 13 }}>{`${q.from.name} · ${q.responses} ${t.nwResponses}${q.neededBy ? ` · ${t.nwNeededBy} ${day(String(q.neededBy).slice(0, 10) + 'T12:00:00', locale)}` : ''}${q.answered ? ` · ${t.nwAnswered}` : ''}`}</P>
  </Card>;

  return (
    <Screen testID="network" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <P muted style={{ fontSize: 13 }}>{t.nwNote}</P>
      <MembersLine />
      <Row style={{ marginBottom: 8 }}>
        {([['meetings', t.nwTabMeetings], ['quotes', t.nwTabQuotes], ['jobs', t.nwTabJobs], ['discussions', t.nwTabDiscussions], ['resources', t.nwTabResources], ['wanted', t.nwTabWanted], ['barter', t.nwTabBarter]] as [Tab, string][]).map(([k, l]) => <Chip key={k} label={l} active={tab === k} onPress={() => { setMsg(null); setTab(k); }} testID={`network-tab-${k}`} />)}
      </Row>
      <P muted style={{ fontSize: 13 }} testID="tab-line">{(t as unknown as Record<string, string>)[`nwLine_${tab}`]}</P>
      {msg ? <Notice tone={msg.tone} testID="network-msg">{msg.text}</Notice> : null}
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />

      {tab === 'meetings' && data && 'o2o' in data ? <>
        <H2>{t.nwYourO2o}</H2>
        {data.o2o!.length ? data.o2o!.map(o => {
          const other = o.viewer === 'requester' ? o.partner : o.requester;
          return <Card key={o.id} testID="o2o-row">
            <Eyebrow>{st(o.status)}</Eyebrow>
            <P style={{ fontWeight: '700' }}>{other.name}</P>
            <P muted style={{ fontSize: 13 }} testID="o2o-when">{o.scheduledAt ? `${t.nwMeeting} ${when(o.scheduledAt)}` : `${t.nwProposed} ${o.proposedTimes.map(when).join(', ')}`}{o.location ? ` · ${o.location}` : ''}</P>
            {o.agenda ? <P style={{ fontSize: 14 }}>{o.agenda}</P> : null}
            <Row>
              {o.viewer === 'partner' && o.status === 'requested' ? o.proposedTimes.map(x => <Button key={x} small kind="line" title={`${t.nwAccept} ${when(x)}`} onPress={o2oAct(o, 'accept', x)} testID="o2o-accept" />) : null}
              {o.viewer === 'partner' && o.status === 'requested' ? <Button small kind="line" title={t.nwDecline} onPress={o2oAct(o, 'decline')} testID="o2o-decline" /> : null}
              {o.status === 'accepted' && o.scheduledAt && new Date(o.scheduledAt).getTime() <= Date.now() ? <Button small kind="line" title={t.nwComplete} onPress={o2oAct(o, 'complete')} testID="o2o-complete" /> : null}
              {['requested', 'accepted'].includes(o.status) ? <Button small kind="line" title={t.nwCancel} onPress={o2oAct(o, 'cancel')} testID="o2o-cancel" /> : null}
            </Row>
          </Card>;
        }) : <P muted testID="o2o-none">{t.nwNoO2o}</P>}
        <Card testID="o2o-form">
          <H2>{t.nwRequestO2o}</H2>
          <BizPicker label={t.nwMeet} value={partner} onChange={setPartner} exclude={[biz]} testID="o2o-partner" />
          {slots.map((x, n) => <Row key={n} style={{ alignItems: 'flex-start' }}>
            <Field label={`${[t.nwFirst, t.nwSecond, t.nwThird][n]} ${t.nwTime}: ${t.nwDate}`} value={x.d} onChangeText={v => setSlots(s => s.map((y, k) => k === n ? { ...y, d: v } : y))} maxLength={10} testID={`o2o-date-${n}`} />
            <Field label={t.nwClock} value={x.h} onChangeText={v => setSlots(s => s.map((y, k) => k === n ? { ...y, h: v } : y))} maxLength={5} testID={`o2o-time-${n}`} />
          </Row>)}
          <Field label={t.nwWhere} placeholder={t.nwWherePh} value={where} onChangeText={setWhere} maxLength={300} testID="o2o-where" />
          <Field label={t.nwAgenda} value={agenda} onChangeText={setAgenda} multiline maxLength={1000} testID="o2o-agenda" />
          <Button title={t.nwSend} disabled={!partner || !times.length} onPress={requestO2o} testID="o2o-send" />
        </Card>
      </> : null}

      {tab === 'quotes' && data && 'mine' in data ? <>
        <H2>{t.nwForYou}</H2>
        {data.incoming!.length ? data.incoming!.map(quoteRow) : <P muted testID="quotes-none-incoming">{t.nwNoForYou}</P>}
        <H2>{t.nwYourQuotes}</H2>
        {data.mine!.length ? data.mine!.map(quoteRow) : <P muted testID="quotes-none-mine">{t.nwNoYourQuotes}</P>}
        <Card testID="quote-form">
          <H2>{t.nwAskQuote}</H2>
          <BizPicker label={t.nwSendTo} value={provider} onChange={setProvider} exclude={[biz]} testID="quote-provider" />
          <Field label={t.nwNeed} value={qt.title} onChangeText={v => setQt({ ...qt, title: v })} maxLength={160} testID="quote-title" />
          <Field label={t.nwDetails} value={qt.details} onChangeText={v => setQt({ ...qt, details: v })} multiline maxLength={4000} testID="quote-details" />
          <Field label={t.nwBudget} value={qt.budget} onChangeText={v => setQt({ ...qt, budget: v })} keyboardType="decimal-pad" maxLength={12} testID="quote-budget" />
          <Field label={t.nwNeededByField} value={qt.neededBy} onChangeText={v => setQt({ ...qt, neededBy: v })} maxLength={10} testID="quote-needed-by" />
          <Button title={t.nwAskQuotes} disabled={qt.title.trim().length < 3 || qt.details.trim().length < 5 || (!!qt.budget.trim() && parseDollars(qt.budget) == null) || (!!qt.neededBy && !DATE.test(qt.neededBy))} onPress={askQuote} testID="quote-send" />
        </Card>
      </> : null}

      {tab === 'jobs' && data && 'jobs' in data ? <>
        <H2>{t.nwOpenJobs}</H2>
        {data.jobs!.length ? data.jobs!.map(j => <Card key={j.id} testID="job-row">
          <Eyebrow>{tx[`nwJob_${j.kind}`] ?? j.kind}</Eyebrow>
          <P style={{ fontWeight: '700' }}>{j.title}</P>
          <P muted style={{ fontSize: 13 }}>{[j.business.name, j.location, j.payText].filter(Boolean).join(' · ')}</P>
          <P style={{ fontSize: 14 }}>{j.description}</P>
          <Row><SaveButton kind="job" refId={j.id} testID="job-save" onError={text => setMsg({ tone: 'error', text })} /></Row>
          {j.applyUrl ? <Button small kind="line" title={t.nwApply} onPress={() => Linking.openURL(j.applyUrl!)} testID="job-apply" />
            : j.applyEmail ? <P style={{ fontSize: 13 }} accessibilityRole="link" onPress={() => Linking.openURL(`mailto:${j.applyEmail}`)}>{`${t.nwApply}: ${j.applyEmail}`}</P> : null}
          {j.business.id === biz && manage ? <Row>
            <Button small kind="line" title={t.nwMarkFilled} onPress={run(() => api(`/v1/network/jobs/${j.id}/status`, { body: { status: 'filled' } }))} testID="job-filled" />
            <Button small kind="line" title={t.nwMarkClosed} onPress={run(() => api(`/v1/network/jobs/${j.id}/status`, { body: { status: 'closed' } }))} testID="job-closed" />
          </Row> : null}
        </Card>) : <P muted testID="jobs-none">{t.nwNoJobs}</P>}
        {manage ? <Card testID="job-form">
          <H2>{t.nwPostJob}</H2>
          <Field label={t.nwJobTitle} value={jb.title} onChangeText={v => setJb({ ...jb, title: v })} maxLength={160} testID="job-title" />
          <P muted style={{ fontSize: 13 }}>{t.nwType}</P>
          <Row style={{ marginBottom: 8 }}>{JOB_KINDS.map(k => <Chip key={k} label={tx[`nwJob_${k}`]!} active={jb.kind === k} onPress={() => setJb({ ...jb, kind: k })} testID={`job-kind-${k}`} />)}</Row>
          <Field label={t.nwLocation} value={jb.location} onChangeText={v => setJb({ ...jb, location: v })} maxLength={160} testID="job-location" />
          <Field label={t.nwPay} placeholder={t.nwPayPh} value={jb.payText} onChangeText={v => setJb({ ...jb, payText: v })} maxLength={120} testID="job-pay" />
          <Field label={t.nwDescription} value={jb.description} onChangeText={v => setJb({ ...jb, description: v })} multiline maxLength={8000} testID="job-description" />
          <Field label={t.nwApplyUrl} value={jb.applyUrl} onChangeText={v => setJb({ ...jb, applyUrl: v })} autoCapitalize="none" keyboardType="url" maxLength={500} testID="job-apply-url" />
          <Field label={t.nwApplyEmail} value={jb.applyEmail} onChangeText={v => setJb({ ...jb, applyEmail: v })} autoCapitalize="none" keyboardType="email-address" maxLength={254} testID="job-apply-email" />
          <Button title={t.nwPostJobBtn} disabled={jb.title.trim().length < 3 || jb.description.trim().length < 20 || (!jb.applyUrl.trim().startsWith('https://') && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(jb.applyEmail.trim()))} onPress={postJob} testID="job-post" />
        </Card> : null}
      </> : null}

      {tab === 'discussions' && data && 'discussions' in data ? <>
        <H2>{t.nwDiscussions}</H2>
        {data.discussions!.length ? data.discussions!.map(d => <Card key={d.id} testID="disc-row" onPress={() => router.push(`/business/discussion/${d.id}`)} label={d.title}>
          <Eyebrow>{tx[`nwCat_${d.category}`] ?? d.category}</Eyebrow>
          <P style={{ fontWeight: '700' }}>{d.title}</P>
          <P muted style={{ fontSize: 13 }}>{`${d.author} · ${d.replies} ${t.nwReplies} · ${day(d.lastReplyAt ?? d.createdAt, locale)}`}</P>
        </Card>) : <P muted testID="disc-none">{t.nwNoDiscussions}</P>}
        <Card testID="disc-form">
          <H2>{t.nwStartDiscussion}</H2>
          <P muted style={{ fontSize: 13 }}>{t.nwCategory}</P>
          <Row style={{ marginBottom: 8 }}>{CATS.map(k => <Chip key={k} label={tx[`nwCat_${k}`]!} active={ds.category === k} onPress={() => setDs({ ...ds, category: k })} testID={`disc-cat-${k}`} />)}</Row>
          <Field label={t.nwTitleField} value={ds.title} onChangeText={v => setDs({ ...ds, title: v })} maxLength={160} testID="disc-title" />
          <Field label={t.nwMessage} value={ds.body} onChangeText={v => setDs({ ...ds, body: v })} multiline maxLength={8000} testID="disc-body" />
          <Button title={t.nwPost} disabled={ds.title.trim().length < 3 || ds.body.trim().length < 5} onPress={startDiscussion} testID="disc-post" />
        </Card>
      </> : null}

      {tab === 'resources' && data && 'resources' in data ? <>
        <H2>{t.nwLibrary}</H2>
        {data.resources!.length ? data.resources!.map(r => <Card key={r.id} testID="res-row">
          <Eyebrow>{`${tx[`nwRes_${r.kind}`] ?? r.kind}${r.reviewDue ? ` · ${t.nwReviewDue}` : ''}`}</Eyebrow>
          <P style={{ fontWeight: '700' }}>{r.title}</P>
          <P muted style={{ fontSize: 13 }}>{`${r.category}${r.description ? ` · ${r.description}` : ''}`}</P>
          <P muted style={{ fontSize: 13 }} testID="res-meta">{[r.source ? `${t.nwSource}: ${r.source}` : '', r.owner?.name ? `${t.nwOwner}: ${r.owner.name}` : '', r.usageRights ? tx[`nwRight_${r.usageRights}`] ?? r.usageRights : '',
            r.version ? `${t.nwVersion} ${r.version}` : '', r.reviewOn ? `${t.nwReviewBy} ${day(r.reviewOn + 'T12:00:00', locale)}` : ''].filter(Boolean).join(' · ')}</P>
          <Row>
            <Button small kind="line" title={t.nwOpen} onPress={() => Linking.openURL(r.url)} testID="res-open" />
            <SaveButton kind="resource" refId={r.id} testID="res-save" onError={text => setMsg({ tone: 'error', text })} />
          </Row>
          {r.mine ? <Row style={{ alignItems: 'flex-end' }}>
            <Field label={t.nwNewReview} value={review[r.id] ?? ''} onChangeText={v => setReview({ ...review, [r.id]: v })} maxLength={10} testID="res-review" />
            <Button small kind="line" title={t.nwSave} disabled={!DATE.test(review[r.id] ?? '')} onPress={run(async () => { await api(`/v1/network/resources/${r.id}`, { method: 'PATCH', body: { reviewOn: review[r.id] } }); setReview({ ...review, [r.id]: '' }); })} testID="res-review-save" />
          </Row> : null}
        </Card>) : <P muted testID="res-none">{t.nwNoResources}</P>}
        <Card testID="res-form">
          <H2>{t.nwShareResource}</H2>
          <Field label={t.nwTitleField} value={rs.title} onChangeText={v => setRs({ ...rs, title: v })} maxLength={160} testID="res-title" />
          <P muted style={{ fontSize: 13 }}>{t.nwType}</P>
          <Row style={{ marginBottom: 8 }}>{RES_KINDS.map(k => <Chip key={k} label={tx[`nwRes_${k}`]!} active={rs.kind === k} onPress={() => setRs({ ...rs, kind: k })} testID={`res-kind-${k}`} />)}</Row>
          <Field label={t.nwCategory} value={rs.category} onChangeText={v => setRs({ ...rs, category: v })} maxLength={60} testID="res-category" />
          <Field label={t.nwLink} value={rs.url} onChangeText={v => setRs({ ...rs, url: v })} autoCapitalize="none" keyboardType="url" maxLength={500} testID="res-url" />
          <Field label={t.nwDescription} value={rs.description} onChangeText={v => setRs({ ...rs, description: v })} multiline maxLength={2000} testID="res-description" />
          <Field label={t.nwSource} value={rs.source} onChangeText={v => setRs({ ...rs, source: v })} maxLength={200} testID="res-source" />
          <P muted style={{ fontSize: 13 }}>{t.nwRights}</P>
          <Row style={{ marginBottom: 8 }}>{RIGHTS.map(k => <Chip key={k} label={tx[`nwRight_${k}`]!} active={rs.usageRights === k} onPress={() => setRs({ ...rs, usageRights: k })} testID={`res-rights-${k}`} />)}</Row>
          <Field label={t.nwVersion} value={rs.version} onChangeText={v => setRs({ ...rs, version: v })} maxLength={40} testID="res-version" />
          <Field label={t.nwReviewOn} value={rs.reviewOn} onChangeText={v => setRs({ ...rs, reviewOn: v })} maxLength={10} testID="res-review-on" />
          <Button title={t.nwShare} disabled={rs.title.trim().length < 3 || rs.category.trim().length < 2 || !rs.url.trim().startsWith('https://') || rs.source.trim().length < 2 || !DATE.test(rs.reviewOn)} onPress={shareResource} testID="res-share" />
        </Card>
      </> : null}

      {(tab === 'wanted' || tab === 'barter') && data && 'posts' in data ? <>
        <H2>{tab === 'wanted' ? t.nwTabWanted : t.nwTabBarter}</H2>
        <P muted style={{ fontSize: 13 }}>{tab === 'wanted' ? t.nwWantedNote : t.nwBarterNote}</P>
        {data.posts!.length ? data.posts!.map(x => <Card key={x.id} testID="ex-row" onPress={() => router.push(`/business/exchange/${x.id}`)} label={x.title}>
          <Eyebrow>{st(x.status)}</Eyebrow>
          <P style={{ fontWeight: '700' }}>{x.title}</P>
          <P muted style={{ fontSize: 13 }}>{`${x.business.name} · ${x.responses} ${t.nwResponses}`}</P>
        </Card>) : <P muted testID="ex-none">{t.nwNothingPosted}</P>}
        {manage ? <Card testID="ex-form">
          <H2>{tab === 'wanted' ? t.nwPostWanted : t.nwOfferTrade}</H2>
          <Field label={t.nwTitleField} value={ex.title} onChangeText={v => setEx({ ...ex, title: v })} maxLength={160} testID="ex-title" />
          <Field label={t.nwDetails} value={ex.details} onChangeText={v => setEx({ ...ex, details: v })} multiline maxLength={4000} testID="ex-details" />
          {tab === 'barter' ? <>
            <Field label={t.nwYouOffer} value={ex.offering} onChangeText={v => setEx({ ...ex, offering: v })} maxLength={1000} testID="ex-offering" />
            <Field label={t.nwYouWant} value={ex.seeking} onChangeText={v => setEx({ ...ex, seeking: v })} maxLength={1000} testID="ex-seeking" />
          </> : null}
          <Field label={t.nwEstValue} value={ex.value} onChangeText={v => setEx({ ...ex, value: v })} keyboardType="decimal-pad" maxLength={12} testID="ex-value" />
          <Button title={t.nwPost} disabled={ex.title.trim().length < 3 || ex.details.trim().length < 5 || (tab === 'barter' && (!ex.offering.trim() || !ex.seeking.trim())) || (!!ex.value.trim() && parseDollars(ex.value) == null)} onPress={postExchange} testID="ex-post" />
        </Card> : <P muted>{t.nwOwnersOnly}</P>}
      </> : null}
    </Screen>
  );
}

export default withMember(Network, true);
