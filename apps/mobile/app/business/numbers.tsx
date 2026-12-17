import React, { useState } from 'react';
import { Linking, View } from 'react-native';
import { router } from 'expo-router';
import { Screen, H2, P, Card, Button, ListItem, LoadState, Chip, Row, Eyebrow, Divider } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { WEB_URL } from '../../src/lib/config';
import { money } from '../../src/lib/format';
import { color } from '../../src/theme';

type Metric = { key: string; group: 'financial' | 'networking' | 'activity'; label: string; value: number | null; format: 'money' | 'count' | 'percent'; definition: string; detail?: string };
type Metrics = { period: { period: string; label: string; from: string; to: string }; metrics: Metric[]; chart: { month: string; receivedCents: number; givenCents: number; referralsReceived: number }[]; method: string };
type Advice = { summary: string; findings: { key: string; label: string; finding: string; evidence: string; action: string | null; link: string | null; missed: boolean }[];
  plan: { day: string; items: { action: string; link: string | null; why: string }[] }[]; method: string };
type Report = { id: string; kind: string; subject: string; period: string };
const PERIODS = ['today', 'week', 'month', 'quarter', 'year', 'lifetime'] as const;

// Business numbers on the phone: Member-to-Member Revenue and networking figures by period with their definitions,
// the Growth Advisor findings from the business's own records, and the monthly reports sent to this member.
export default function Numbers() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const biz = business!.id;
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>('month');
  const [openDef, setOpenDef] = useState<string | null>(null);
  const m = useLoad(() => api<Metrics>(`/v1/revenue-reports/metrics?businessId=${biz}&period=${period}`), [biz, period], `metrics-${biz}-${period}`);
  const a = useLoad(() => api<Advice>(`/v1/growth-advisor?businessId=${biz}`), [biz], `advisor-${biz}`);
  const r = useLoad(() => api<{ reports: Report[] }>('/v1/monthly-reports').then(x => x.reports), [], 'monthly-reports');
  const label: Record<string, string> = { today: t.periodToday, week: t.periodWeek, month: t.periodMonth, quarter: t.periodQuarter, year: t.periodYear, lifetime: t.periodLifetime };
  const show = (x: Metric) => x.value == null ? t.notAvailable : x.format === 'money' ? money(x.value, locale) : x.format === 'percent' ? `${x.value}%` : String(x.value);
  const open = (link: string | null) => { if (link) Linking.openURL(WEB_URL + link); };
  const max = Math.max(1, ...(m.data?.chart ?? []).map(c => c.receivedCents));
  const group = (g: Metric['group']) => m.data?.metrics.filter(x => x.group === g).map(x => <ListItem key={x.key} testID={'metric-' + x.key} title={`${x.label}: ${show(x)}`}
    subtitle={openDef === x.key ? x.definition : x.detail ?? null} onPress={() => setOpenDef(openDef === x.key ? null : x.key)} />);
  return (
    <Screen testID="numbers" refreshing={m.loading} onRefresh={() => { m.reload(); a.reload(); r.reload(); }} edges={['bottom']}>
      <Row style={{ marginBottom: 12 }}>{PERIODS.map(p => <Chip key={p} testID={'period-' + p} label={label[p]!} active={period === p} onPress={() => setPeriod(p)} />)}</Row>
      <LoadState loading={m.loading} error={m.error} offline={m.offline} onRetry={m.reload} hasData={!!m.data} />
      {m.data ? <>
        <Eyebrow>{`${m.data.period.from} – ${m.data.period.to}`}</Eyebrow>
        <H2>{t.financial}</H2>
        {group('financial')}
        <H2>{t.networking}</H2>
        {group('networking')}
        <H2>{t.activity}</H2>
        <View testID="numbers-activity">{group('activity')}</View>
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
    </Screen>
  );
}
