import React, { useState } from 'react';
import { Linking, View } from 'react-native';
import { VisibilityCard } from '../../src/components/visibility';
import { PageIntro } from '../../src/components/pageintro';
import { router } from 'expo-router';
import { Screen, H2, P, Card, Button, ListItem, LoadState, Chip, Row, Eyebrow, Divider, Notice } from '../../src/components/ui';
import { api, ApiError, authHeaders, url } from '../../src/lib/api';
import { saveBytes } from '../../src/lib/files';
import { errorText } from '../../src/lib/errors';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { WEB_URL } from '../../src/lib/config';
import { money } from '../../src/lib/format';
import { color } from '../../src/theme';
import { withMember } from '../../src/components/membergate';

type Metric = { key: string; group: 'financial' | 'networking' | 'activity'; label: string; value: number | null; format: 'money' | 'count' | 'percent'; definition: string; detail?: string };
type Metrics = { period: { period: string; label: string; from: string; to: string }; metrics: Metric[]; chart: { month: string; receivedCents: number; givenCents: number; referralsReceived: number }[]; method: string };
type Advice = { summary: string; findings: { key: string; label: string; finding: string; evidence: string; action: string | null; link: string | null; missed: boolean }[];
  plan: { day: string; items: { action: string; link: string | null; why: string }[] }[]; method: string };
type Report = { id: string; kind: string; subject: string; period: string };
// Website RR-95 (S25-0501): leads added in the period by their original source, with what they became.
type LeadSources = { period: { from: string; to: string }; sources: { source: string; label: string; leads: number; withOpportunity: number; converted: number; wonValueCents: number; conversionPercent: number | null }[]; definition: string };
type Records = { columns: string[]; rows: (string | number)[][]; note?: string };
const PERIODS = ['today', 'week', 'month', 'quarter', 'year', 'lifetime'] as const;

// Business numbers on the phone: Member-to-Member Revenue and networking figures by period with their definitions,
// the Growth Advisor findings from the business's own records, and the monthly reports sent to this member.
function Numbers() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const biz = business!.id;
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>('month');
  const [openDef, setOpenDef] = useState<string | null>(null);
  const m = useLoad(() => api<Metrics>(`/v1/revenue-reports/metrics?businessId=${biz}&period=${period}`), [biz, period], `metrics-${biz}-${period}`);
  const a = useLoad(() => api<Advice>(`/v1/growth-advisor?businessId=${biz}`), [biz], `advisor-${biz}`);
  const r = useLoad(() => api<{ reports: Report[] }>('/v1/monthly-reports').then(x => x.reports), [], 'monthly-reports');
  const ls = useLoad(() => api<LeadSources>(`/v1/revenue-reports/lead-sources?businessId=${biz}&period=${period}`), [biz, period], `lead-sources-${biz}-${period}`);
  const [leads, setLeads] = useState<Records | null>(null); const [lsMsg, setLsMsg] = useState<string | null>(null);
  const tx = t as unknown as Record<string, string>;
  const srcLabel = (k: string, fallback: string) => tx[`leadSrc_${k}`] ?? fallback;
  const showLeads = async () => {
    setLsMsg(null);
    if (leads) { setLeads(null); return; }
    try { setLeads(await api<Records>(`/v1/revenue-reports/metrics/records?businessId=${biz}&period=${period}&metric=crm_leads`)); } catch (e) { setLsMsg(errorText(e, t)); }
  };
  const csv = async () => {
    setLsMsg(null);
    try {
      const res = await fetch(url(`/v1/revenue-reports/metrics.csv?businessId=${biz}&period=${period}&report=lead_sources`), { headers: await authHeaders() });
      if (!res.ok) throw new ApiError(res.status, 'download_failed', '');
      // The browser preview cannot read the file name header across origins, so the name is built the same way the API builds it.
      const name = ls.data ? `lead-sources-${ls.data.period.from}-${ls.data.period.to}.csv` : 'lead-sources.csv';
      await saveBytes(name, new Uint8Array(await res.arrayBuffer()), 'text/csv');
    } catch (e) { setLsMsg(errorText(e, t)); }
  };
  const label: Record<string, string> = { today: t.periodToday, week: t.periodWeek, month: t.periodMonth, quarter: t.periodQuarter, year: t.periodYear, lifetime: t.periodLifetime };
  const show = (x: Metric) => x.value == null ? t.notAvailable : x.format === 'money' ? money(x.value, locale) : x.format === 'percent' ? `${x.value}%` : String(x.value);
  const open = (link: string | null) => { if (link) Linking.openURL(WEB_URL + link); };
  const max = Math.max(1, ...(m.data?.chart ?? []).map(c => c.receivedCents));
  const group = (g: Metric['group']) => m.data?.metrics.filter(x => x.group === g).map(x => <ListItem key={x.key} testID={'metric-' + x.key} title={`${x.label}: ${show(x)}`}
    subtitle={openDef === x.key ? x.definition : x.detail ?? null} onPress={() => setOpenDef(openDef === x.key ? null : x.key)} />);
  return (
    <Screen testID="numbers" refreshing={m.loading} onRefresh={() => { m.reload(); a.reload(); r.reload(); ls.reload(); }} edges={['bottom']}>
      <PageIntro k="numbers" />
      <Row style={{ marginBottom: 12 }}>{PERIODS.map(p => <Chip key={p} testID={'period-' + p} label={label[p]!} active={period === p} onPress={() => { setPeriod(p); setLeads(null); }} />)}</Row>
      <LoadState loading={m.loading} error={m.error} offline={m.offline} onRetry={m.reload} hasData={!!m.data} />
      {m.data ? <>
        <Eyebrow>{`${m.data.period.from} – ${m.data.period.to}`}</Eyebrow>
        <H2>{t.financial}</H2>
        {group('financial')}
        <H2>{t.networking}</H2>
        {group('networking')}
        <H2>{t.activity}</H2>
        <View testID="numbers-activity">{group('activity')}</View>
        {ls.data ? <Card testID="lead-sources">
          <Eyebrow>{t.leadSources}</Eyebrow>
          {ls.data.sources.length ? ls.data.sources.map(x => <View key={x.source} testID="lead-source" style={{ paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: color.ivory200 }}>
            <P style={{ fontWeight: '700' }}>{srcLabel(x.source, x.label)}</P>
            <P style={{ fontSize: 13 }}>{`${t.lsLeads} ${x.leads} · ${t.lsWithOpp} ${x.withOpportunity} · ${t.lsConverted} ${x.converted} · ${t.lsConversion} ${x.conversionPercent == null ? t.notAvailable : `${x.conversionPercent}%`} · ${t.lsWonValue} ${money(x.wonValueCents, locale)}`}</P>
          </View>) : <P muted testID="lead-sources-none">{t.lsNone}</P>}
          <P muted style={{ fontSize: 12, marginTop: 6 }}>{ls.data.definition}</P>
          <Row style={{ marginTop: 6 }}>
            <Button small kind="line" title={leads ? t.lsHideLeads : t.lsSeeLeads} onPress={showLeads} testID="lead-records-open" />
            <Button small kind="line" title={t.lsCsv} onPress={csv} testID="lead-sources-csv" />
          </Row>
          {lsMsg ? <Notice tone="error" testID="lead-sources-msg">{lsMsg}</Notice> : null}
          {leads ? <View testID="lead-records">{leads.rows.length ? leads.rows.map((row, i) => <View key={i} testID="lead-record" style={{ paddingVertical: 4 }}>
            <P style={{ fontSize: 13 }}>{`${row[1] || '—'} · ${row[0]}`}</P>
            <P muted style={{ fontSize: 12 }}>{[row[2], row[3], row[4], row[5] === '' || row[5] == null ? null : money(Number(row[5]), locale)].filter(Boolean).join(' · ')}</P>
          </View>) : <P muted>{t.lsNone}</P>}</View> : null}
        </Card> : null}
        <Card testID="numbers-chart">
          <Eyebrow>{t.m2mRevenue}</Eyebrow>
          {m.data.chart.map(c => <View key={c.month} style={{ flexDirection: 'row', alignItems: 'center', marginVertical: 2 }}>
            <P muted style={{ width: 70, fontSize: 12 }}>{c.month}</P>
            <View style={{ height: 10, borderRadius: 5, backgroundColor: color.gold500, width: `${Math.round((c.receivedCents / max) * 60)}%`, minWidth: c.receivedCents ? 4 : 0 }} />
            <P muted style={{ fontSize: 12, marginLeft: 6 }}>{money(c.receivedCents, locale)}</P>
          </View>)}
        </Card>
        <P muted style={{ fontSize: 13 }}>{m.data.method}</P>
      </> : null}
      <Divider />
      <H2>{t.growthAdvisor}</H2>
      <LoadState loading={a.loading} error={a.error} offline={a.offline} onRetry={a.reload} hasData={!!a.data} />
      {a.data ? <>
        <P testID="advisor-summary">{a.data.summary}</P>
        {a.data.findings.map(f => <ListItem key={f.key} testID="advisor-finding" title={(f.missed ? `${t.needsAttention} · ` : '') + f.label} subtitle={[f.finding, f.action].filter(Boolean).join(' · ')}
          onPress={f.link ? () => open(f.link) : undefined} />)}
        <Eyebrow>{t.weekPlan}</Eyebrow>
        {a.data.plan.map(d => <Card key={d.day} testID="advisor-day"><P style={{ fontWeight: '700' }}>{d.day}</P>{d.items.map((i, n) => <P key={n} onPress={i.link ? () => open(i.link) : undefined}>{i.action}</P>)}</Card>)}
        <P muted style={{ fontSize: 13 }}>{a.data.method}</P>
      </> : null}
      <Divider />
      <H2>{t.monthlyReports}</H2>
      <LoadState loading={r.loading} error={r.error} offline={r.offline} onRetry={r.reload} hasData={!!r.data} />
      {r.data && !r.data.length ? <P muted>{t.noMonthlyReports}</P> : null}
      {r.data?.map(x => <ListItem key={x.id} testID="monthly-report" title={`${x.period} · ${x.subject}`} subtitle={x.kind} onPress={() => router.push(`/business/report/${x.id}`)} />)}
      {biz ? <VisibilityCard biz={biz} /> : null}
    </Screen>
  );
}

export default withMember(Numbers, true);
