import { CampaignRehearsals } from './crmrehearsals';
import { MessageReadiness } from './msgreadiness';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { P, H2, Card, Field, Button, Notice, Chip, Row, LoadState, ListItem } from './ui';
import { api, authHeaders, url, ApiError } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';
import { money, day, monthLabel, todayIso } from '../lib/format';
import { saveBytes } from '../lib/files';
import { contactName, type Contact } from '../lib/crm';
import { CrossPromotions } from './crosspromos';

// The website's CRM Social and Marketing tabs (/v1/crm/:biz/campaigns and /v1/crm/:biz/marketing). Tracked campaign links count clicks and leads;
// spend, impressions and ad clicks are typed in by hand, and nothing is pulled from ad networks or social platforms.
type Campaign = { id: string; name: string; channel: string; campaignType: string | null; status: string; trackedUrl: string | null; clicks: number; uniqueDailyVisitors: number; leads: number };
type Returns = { id: string; name: string; channel: string; spentCents: number | null; impressions: number | null; adClicks: number | null; trackedClicks: number; leads: number; won: number; wonValueCents: number; costPerLeadCents: number | null; wonValueToSpend: number | null };
type Plan = { id: string; month: string; objective: string; channel: string; budgetCents: number; leadGoal: number; status: string };
type Marketing = { campaigns: Returns[]; plan: Plan[]; sources: { source: string; contacts: number }[]; definitions: string };
// Platform names are brand names, the same in both languages.
const BRAND: Record<string, string> = { facebook: 'Facebook', instagram: 'Instagram', linkedin: 'LinkedIn', tiktok: 'TikTok', youtube: 'YouTube', x: 'X', threads: 'Threads', pinterest: 'Pinterest', snapchat: 'Snapchat', whatsapp: 'WhatsApp' };
export const SOCIAL = ['facebook', 'instagram', 'linkedin', 'tiktok', 'youtube', 'x', 'threads', 'pinterest', 'snapchat', 'whatsapp', 'google_business'];
// Website RR-112: campaign types in the agreed order, matching the member app. Empty means no type.
export const CAMPAIGN_TYPES = ['product_launch', 'grand_opening', 'business_introduction', 'educational_video', 'event_promotion', 'business_anniversary', 'community_initiative', 'special_offer', 'new_service_announcement'];
const PLAN_CHANNELS = ['Social', 'Email', 'Member events', 'Member texts (test mode)', 'Referrals', 'Search ads', 'Print', 'Other'];
const STATUSES = ['planned', 'active', 'completed', 'canceled'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^20\d{2}-(0[1-9]|1[0-2])$/;
class LocalProblem extends Error {}
/** Dollars typed by hand, zero allowed, to cents. */
export const centsOf = (s: string): number | null => { const v = s.replace(/[$,\s]/g, ''); return /^\d+(\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : null; };
const whole = (s: string): number | null => /^\d+$/.test(s.trim()) ? Number(s.trim()) : null;

function useMsg() {
  const { t } = useI18n();
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, fn: () => Promise<unknown>, ok: string, after?: () => void) => {
    setMsg(null); setBusy(key);
    try { await fn(); setMsg({ tone: 'ok', text: ok }); after?.(); } catch (e) { setMsg({ tone: 'error', text: e instanceof LocalProblem ? e.message : errorText(e, t) }); } finally { setBusy(null); }
  };
  return { msg, setMsg, busy, run };
}

export function SocialTab({ biz, manager, type: initialType }: { biz: string; manager: boolean; type?: string }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const camps = useLoad(() => api<{ campaigns: Campaign[] }>(`/v1/crm/${biz}/campaigns`).then(r => r.campaigns.filter(c => SOCIAL.includes(c.channel))), [biz]);
  const leads = useLoad(() => api<{ contacts: (Contact & { sourceDetail: string | null; emailOk: boolean; createdAt: string })[] }>(`/v1/crm/${biz}/contacts?source=social&limit=100`).then(r => r.contacts), [biz]);
  const { msg, setMsg, busy, run } = useMsg();
  const [f, setF] = useState({ name: '', channel: '', campaignType: '', destinationUrl: '', startsOn: '', endsOn: '' });
  const [ty, setTy] = useState<string | null>(initialType === 'none' || CAMPAIGN_TYPES.includes(initialType ?? '') ? initialType! : null);
  const [editing, setEditing] = useState<string | null>(null);
  const typeName = (k: string | null) => k ? tx[`ctT_${k}`] ?? k : t.ctNone;
  const list = camps.data ?? [];
  const sum = (k: 'clicks' | 'uniqueDailyVisitors' | 'leads') => list.reduce((s, c) => s + c[k], 0);
  const create = () => run('create', async () => {
    if (!f.name.trim()) throw new LocalProblem(t.mkNeedName);
    if (!f.channel) throw new LocalProblem(t.mkNeedPlatform);
    if (!/^https:\/\/\S+$/.test(f.destinationUrl.trim())) throw new LocalProblem(t.mkNeedHttps);
    if ((f.startsOn && !DATE.test(f.startsOn)) || (f.endsOn && !DATE.test(f.endsOn))) throw new LocalProblem(t.mkBadDate);
    await api(`/v1/crm/${biz}/campaigns`, { body: { name: f.name.trim(), channel: f.channel, destinationUrl: f.destinationUrl.trim(), ...(f.campaignType ? { campaignType: f.campaignType } : {}), ...(f.startsOn ? { startsOn: f.startsOn } : {}), ...(f.endsOn ? { endsOn: f.endsOn } : {}) } });
  }, t.mkCreated, () => { setF({ name: '', channel: '', campaignType: '', destinationUrl: '', startsOn: '', endsOn: '' }); camps.reload(); });
  const setType = (c: Campaign, k: string) => run('ty' + c.id, () => api(`/v1/crm/${biz}/campaigns/${c.id}`, { method: 'PATCH', body: { campaignType: k } }), t.mkSaved, () => { setEditing(null); camps.reload(); });
  const shown = ty ? list.filter(c => ty === 'none' ? c.campaignType == null : c.campaignType === ty) : list;
  const copy = async (c: Campaign) => { if (!c.trackedUrl) return; await Clipboard.setStringAsync(c.trackedUrl); setMsg({ tone: 'ok', text: t.lfCopied }); };
  return (
    <View testID="crm-social">
      {msg ? <Notice tone={msg.tone} testID="mk-msg">{msg.text}</Notice> : null}
      <LoadState loading={camps.loading} error={camps.error} onRetry={camps.reload} hasData={!!camps.data} />
      {camps.data ? <Card testID="so-stats">
        <P testID="so-stat-campaigns">{`${t.soCampaigns}: ${list.length}`}</P>
        <P testID="so-stat-clicks">{`${t.soClicks}: ${sum('clicks')}`}</P>
        <P testID="so-stat-visitors">{`${t.soVisitors}: ${sum('uniqueDailyVisitors')}`}</P>
        <P testID="so-stat-leads">{`${t.soLeads}: ${sum('leads')}`}</P>
      </Card> : null}
      {manager ? <Card testID="so-new">
        <H2>{t.soNew}</H2>
        <P muted style={{ fontSize: 13 }}>{t.soNewNote}</P>
        <Field label={t.soName} value={f.name} onChangeText={v => setF({ ...f, name: v })} maxLength={120} testID="so-name" />
        <P muted style={{ fontSize: 13 }}>{t.soPlatform}</P>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
          {SOCIAL.map(k => <Chip key={k} label={BRAND[k] ?? tx[`soCh_${k}`] ?? k} active={f.channel === k} onPress={() => setF({ ...f, channel: k })} testID={`so-ch-${k}`} />)}
        </View>
        <P muted style={{ fontSize: 13 }}>{t.ctType}</P>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
          <Chip label={t.ctNone} active={!f.campaignType} onPress={() => setF({ ...f, campaignType: '' })} testID="so-type-none" />
          {CAMPAIGN_TYPES.map(k => <Chip key={k} label={typeName(k)} active={f.campaignType === k} onPress={() => setF({ ...f, campaignType: k })} testID={`so-type-${k}`} />)}
        </View>
        <Field label={t.soDest} value={f.destinationUrl} onChangeText={v => setF({ ...f, destinationUrl: v })} autoCapitalize="none" keyboardType="url" maxLength={500} testID="so-dest" />
        <Field label={t.soStarts} value={f.startsOn} onChangeText={v => setF({ ...f, startsOn: v })} placeholder="YYYY-MM-DD" maxLength={10} testID="so-starts" />
        <Field label={t.soEnds} value={f.endsOn} onChangeText={v => setF({ ...f, endsOn: v })} placeholder="YYYY-MM-DD" maxLength={10} testID="so-ends" />
        <Button title={t.soCreate} busy={busy === 'create'} onPress={create} testID="so-create" />
      </Card> : null}
      <H2>{t.soResults}</H2>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }} testID="so-filter">
        <Chip label={t.ctAll} active={!ty} onPress={() => setTy(null)} testID="so-filter-all" />
        {[...CAMPAIGN_TYPES, 'none'].map(k => <Chip key={k} label={k === 'none' ? t.ctNone : typeName(k)} active={ty === k} onPress={() => setTy(k)} testID={`so-filter-${k}`} />)}
      </View>
      {camps.data && !list.length ? <P muted>{t.soNone}</P> : camps.data && !shown.length ? <P muted testID="so-none-of-type">{t.ctNoneOfType}</P> : null}
      {shown.map(c => <Card key={c.id} testID="so-campaign">
        <P style={{ fontWeight: '700' }}>{`${c.name}, ${BRAND[c.channel] ?? tx[`soCh_${c.channel}`] ?? c.channel}`}</P>
        {c.campaignType ? <P style={{ fontSize: 13 }} testID="so-type-tag">{typeName(c.campaignType)}</P> : null}
        <P>{`${t.soClicks}: ${c.clicks}. ${t.soVisitors}: ${c.uniqueDailyVisitors}. ${t.soLeads}: ${c.leads}. ${tx[`mkSt_${c.status}`] ?? c.status}`}</P>
        {c.trackedUrl ? <><P style={{ fontSize: 13 }} testID="so-link">{c.trackedUrl}</P>
          <Button small kind="line" title={t.lfCopy} onPress={() => copy(c)} testID="so-copy" /></> : null}
        {manager ? editing === c.id ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }} testID="so-type-pick">
          <Chip label={t.ctNone} active={c.campaignType == null} onPress={() => setType(c, 'none')} testID="so-set-none" />
          {CAMPAIGN_TYPES.map(k => <Chip key={k} label={typeName(k)} active={c.campaignType === k} onPress={() => setType(c, k)} testID={`so-set-${k}`} />)}
        </View> : <Button small kind="line" title={t.ctChange} onPress={() => setEditing(c.id)} testID="so-change-type" /> : null}
      </Card>)}
      <P muted style={{ fontSize: 13 }}>{t.soPlatformsNote}</P>
      <H2>{t.soSocialLeads}</H2>
      <LoadState loading={leads.loading} error={leads.error} onRetry={leads.reload} hasData={!!leads.data} />
      {leads.data && !leads.data.length ? <P muted>{t.soNoLeads}</P> : null}
      {leads.data?.slice(0, 20).map(c => <ListItem key={c.id} testID="so-lead" title={contactName(c)}
        subtitle={`${c.sourceDetail ?? t.soCh_social}, ${t.soAdded} ${day(c.createdAt.slice(0, 10), locale)}, ${c.emailOk ? t.soEmailOk : t.soNoPermission}`} />)}
      <CrossPromotions biz={biz} />
    </View>
  );
}

export function MarketingTab({ biz }: { biz: string }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const mk = useLoad(() => api<Marketing>(`/v1/crm/${biz}/marketing`), [biz]);
  const { msg, setMsg, busy, run } = useMsg();
  const [figs, setFigs] = useState<Record<string, { spend: string; impressions: string; adClicks: string }>>({});
  useEffect(() => {
    if (!mk.data) return;
    setFigs(Object.fromEntries(mk.data.campaigns.map(c => [c.id, { spend: c.spentCents == null ? '' : String(c.spentCents / 100), impressions: c.impressions == null ? '' : String(c.impressions), adClicks: c.adClicks == null ? '' : String(c.adClicks) }])));
  }, [mk.data]);
  const [q, setQ] = useState(''); const [query, setQuery] = useState('');
  useEffect(() => { const h = setTimeout(() => setQuery(q.trim()), 350); return () => clearTimeout(h); }, [q]);
  const found = useLoad(() => query ? api<{ contacts: Contact[] }>(`/v1/crm/${biz}/contacts?limit=10&q=${encodeURIComponent(query)}`).then(r => r.contacts) : Promise.resolve([] as Contact[]), [biz, query]);
  const [pick, setPick] = useState<Contact | null>(null); const [camp, setCamp] = useState<string | null>(null);
  const [plan, setPlan] = useState({ month: todayIso().slice(0, 7), objective: '', channel: '', budget: '0', goal: '0' });
  const saveFigs = (c: Returns) => run('fig' + c.id, async () => {
    const v = figs[c.id] ?? { spend: '', impressions: '', adClicks: '' };
    const spendCents = centsOf(v.spend), impressions = whole(v.impressions), adClicks = whole(v.adClicks);
    if (spendCents == null || impressions == null || adClicks == null) throw new LocalProblem(t.mkFigsNeeded);
    if (adClicks > impressions) throw new LocalProblem(t.mkClicksOver);
    await api(`/v1/crm/${biz}/marketing/campaigns/${c.id}`, { method: 'PUT', body: { spendCents, impressions, adClicks } });
  }, t.mkSaved, mk.reload);
  const assign = () => run('assign', async () => {
    if (!pick || !camp) throw new LocalProblem(t.mkPickBoth);
    await api(`/v1/crm/${biz}/contacts/${pick.id}`, { method: 'PATCH', body: { sourceDetail: `campaign:${camp}` } });
  }, t.mkAssigned, () => { setPick(null); setCamp(null); setQ(''); mk.reload(); });
  const addPlan = () => run('plan', async () => {
    const budgetCents = centsOf(plan.budget), leadGoal = whole(plan.goal);
    if (!MONTH.test(plan.month)) throw new LocalProblem(t.mkBadMonth);
    if (!plan.objective.trim()) throw new LocalProblem(t.mkNeedObjective);
    if (!plan.channel) throw new LocalProblem(t.mkNeedChannel);
    if (budgetCents == null || leadGoal == null) throw new LocalProblem(t.mkFigsNeeded);
    await api(`/v1/crm/${biz}/marketing/plan`, { body: { month: plan.month, objective: plan.objective.trim(), channel: plan.channel, budgetCents, leadGoal } });
  }, t.mkPlanAdded, () => { setPlan({ ...plan, objective: '', budget: '0', goal: '0' }); mk.reload(); });
  const csv = async (section: 'campaigns' | 'plan' | 'sources') => {
    setMsg(null);
    try {
      const res = await fetch(url(`/v1/crm/${biz}/marketing?format=csv&section=${section}`), { headers: await authHeaders() });
      if (!res.ok) throw new ApiError(res.status, 'download_failed', '');
      await saveBytes(`thenet-marketing-${section}.csv`, new Uint8Array(await res.arrayBuffer()), 'text/csv');
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const denied = mk.error instanceof ApiError && mk.error.status === 403;
  if (denied) return <P muted testID="mk-denied">{t.rpDenied}</P>;
  const d = mk.data;
  const fig = (label: string, value: string, testID?: string) => <Row style={{ justifyContent: 'space-between' }}><P style={{ fontSize: 13 }}>{label}</P><P style={{ fontSize: 13, fontWeight: '700' }} testID={testID}>{value}</P></Row>;
  return (
    <View testID="crm-marketing">
      {msg ? <Notice tone={msg.tone} testID="mk-msg">{msg.text}</Notice> : null}
      <LoadState loading={mk.loading} error={mk.error} onRetry={mk.reload} hasData={!!d} />
      {d ? <>
        <Row style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
          <Button small kind="line" title={t.mkCsvCampaigns} onPress={() => csv('campaigns')} testID="mk-csv-campaigns" />
          <Button small kind="line" title={t.mkCsvPlan} onPress={() => csv('plan')} testID="mk-csv-plan" />
          <Button small kind="line" title={t.mkCsvSources} onPress={() => csv('sources')} testID="mk-csv-sources" />
        </Row>
        <MessageReadiness biz={biz} />
        <CampaignRehearsals biz={biz} campaigns={d.campaigns.map(c => ({ id: c.id, name: c.name }))} />
        <H2>{t.mkReturns}</H2>
        <P muted style={{ fontSize: 13 }}>{t.mkDefinitions}</P>
        {!d.campaigns.length ? <P muted>{t.mkNoCampaigns}</P> : null}
        {d.campaigns.map(c => { const v = figs[c.id] ?? { spend: '', impressions: '', adClicks: '' }; return <Card key={c.id} testID="mk-campaign">
          <P style={{ fontWeight: '700' }}>{`${c.name}, ${BRAND[c.channel] ?? tx[`soCh_${c.channel}`] ?? c.channel.replace(/_/g, ' ')}`}</P>
          {fig(t.mkTracked, String(c.trackedClicks), 'mk-tracked')}
          {fig(t.soLeads, String(c.leads), 'mk-leads')}
          {fig(t.mkWon, String(c.won), 'mk-won')}
          {fig(t.mkWonValue, money(c.wonValueCents, locale), 'mk-won-value')}
          {fig(t.mkSpend, c.spentCents == null ? t.mkNotEntered : money(c.spentCents, locale), 'mk-spend')}
          {fig(t.mkCpl, c.costPerLeadCents == null ? t.notAvailable : money(c.costPerLeadCents, locale), 'mk-cpl')}
          {fig(t.mkImpressions, c.impressions == null ? t.mkNotEntered : String(c.impressions), 'mk-impressions')}
          {fig(t.mkAdClicks, c.adClicks == null ? t.mkNotEntered : String(c.adClicks), 'mk-adclicks')}
          {fig(t.mkPerDollar, c.wonValueToSpend == null ? t.notAvailable : money(Math.round(c.wonValueToSpend * 100), locale), 'mk-per-dollar')}
          <Field label={t.mkSpendIn} value={v.spend} onChangeText={x => setFigs(s => ({ ...s, [c.id]: { ...v, spend: x } }))} keyboardType="decimal-pad" testID="mk-in-spend" />
          <Field label={t.mkImpressions} value={v.impressions} onChangeText={x => setFigs(s => ({ ...s, [c.id]: { ...v, impressions: x } }))} keyboardType="number-pad" testID="mk-in-impressions" />
          <Field label={t.mkAdClicks} value={v.adClicks} onChangeText={x => setFigs(s => ({ ...s, [c.id]: { ...v, adClicks: x } }))} keyboardType="number-pad" testID="mk-in-adclicks" />
          <Button kind="line" title={t.mkSaveFigs} busy={busy === 'fig' + c.id} onPress={() => saveFigs(c)} testID="mk-save-figs" />
        </Card>; })}

        {d.campaigns.length ? <Card testID="mk-assign">
          <H2>{t.mkAssign}</H2>
          <P muted style={{ fontSize: 13 }}>{t.mkAssignNote}</P>
          <Field label={t.mkFindContact} value={q} onChangeText={v => { setQ(v); setPick(null); }} testID="mk-find" />
          {pick ? <P testID="mk-picked" style={{ fontWeight: '700' }}>{contactName(pick)}</P> : found.data?.map(c => <ListItem key={c.id} testID="mk-found" title={contactName(c)} subtitle={c.email} onPress={() => setPick(c)} />)}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 8 }}>
            {d.campaigns.map(c => <Chip key={c.id} label={c.name} active={camp === c.id} onPress={() => setCamp(c.id)} testID="mk-assign-campaign" />)}
          </View>
          <Button title={t.mkAssignGo} busy={busy === 'assign'} disabled={!pick || !camp} onPress={assign} testID="mk-assign-go" />
        </Card> : null}

        <H2>{t.mkSources}</H2>
        {d.sources.length ? d.sources.map(s => <Row key={s.source} style={{ justifyContent: 'space-between' }}><P testID="mk-source">{tx[`src_${s.source}`] ?? s.source.replace(/_/g, ' ')}</P><P style={{ fontWeight: '700' }}>{String(s.contacts)}</P></Row>) : <P muted>{t.mkNoContacts}</P>}

        <Card testID="mk-plan-add">
          <H2>{t.mkPlanAdd}</H2>
          <Field label={t.mkMonth} value={plan.month} onChangeText={v => setPlan({ ...plan, month: v })} placeholder="YYYY-MM" maxLength={7} testID="mk-month" />
          <Field label={t.mkObjective} value={plan.objective} onChangeText={v => setPlan({ ...plan, objective: v })} maxLength={200} testID="mk-objective" />
          <P muted style={{ fontSize: 13 }}>{t.mkChannel}</P>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
            {PLAN_CHANNELS.map((k, i) => <Chip key={k} label={tx[`mkPc_${i}`] ?? k} active={plan.channel === k} onPress={() => setPlan({ ...plan, channel: k })} testID="mk-plan-channel" />)}
          </View>
          <Field label={t.mkBudget} value={plan.budget} onChangeText={v => setPlan({ ...plan, budget: v })} keyboardType="decimal-pad" testID="mk-budget" />
          <Field label={t.mkGoal} value={plan.goal} onChangeText={v => setPlan({ ...plan, goal: v })} keyboardType="number-pad" testID="mk-goal" />
          <Button title={t.mkPlanAddGo} busy={busy === 'plan'} onPress={addPlan} testID="mk-plan-go" />
        </Card>
        <H2>{t.mkPlan}</H2>
        {d.plan.length ? d.plan.map(p => <Card key={p.id} testID="mk-plan-item">
          <P style={{ fontWeight: '700' }}>{`${monthLabel(p.month, locale)}: ${p.objective}`}</P>
          <P muted style={{ fontSize: 13 }}>{`${tx[`mkPc_${PLAN_CHANNELS.indexOf(p.channel)}`] ?? p.channel}, ${money(p.budgetCents, locale)} ${t.mkBudgetWord}, ${t.mkGoalWord.replace('{n}', String(p.leadGoal))}, ${tx[`mkSt_${p.status}`] ?? p.status}`}</P>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {STATUSES.map(s => <Chip key={s} label={tx[`mkSt_${s}`] ?? s} active={p.status === s} onPress={() => p.status === s ? undefined : run('st' + p.id, () => api(`/v1/crm/${biz}/marketing/plan/${p.id}`, { method: 'PATCH', body: { status: s } }), t.mkSaved, mk.reload)} testID={`mk-plan-${s}`} />)}
          </View>
        </Card>) : <P muted>{t.mkNoPlan}</P>}
      </> : null}
    </View>
  );
}
