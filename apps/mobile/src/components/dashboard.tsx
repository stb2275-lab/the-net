import React from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { Card, Eyebrow, H2, P, Button } from './ui';
import { color, space } from '../theme';
import { useI18n } from '../lib/i18n';
import { day } from '../lib/format';

// Personalized daily dashboard from GET /v1/dashboard (website A-05). Every figure is a count of the member's own records.
export type Daily = {
  member: boolean; note: string;
  counts: { unreadMessages: number; referralsAwaiting: number; newMatches: number; savedGrants: number; openContracts: number; newInquiries: number; outstandingTasks: number; featuredBy: number };
  matches: { businessId: string; name: string; slug: string; city: string | null; industry: string | null; why: string }[];
  referrals: { id: string; number: string; summary: string; stage: string; other: string; needsYou: boolean }[];
  tasks: { id: string; title: string; dueAt?: string | null; dueOn?: string | null; kind: 'crm' | 'grant'; projectId?: string; overdue?: boolean }[];
  marketplace: { inquiries: { id: string; listing: string; from: string; at: string }[] };
};

function Tile({ n, label, onPress, testID }: { n: number; label: string; onPress: () => void; testID: string }) {
  return (
    <View style={{ width: '50%', padding: 4 }}>
      <Text testID={testID} accessibilityRole="button" onPress={onPress}
        style={{ backgroundColor: color.ivory50, borderRadius: 10, borderWidth: 1, borderColor: color.line, padding: space(3), color: color.emerald950 }}>
        <Text style={{ fontSize: 22, fontWeight: '800' }}>{n}</Text>{'\n'}<Text style={{ fontSize: 13, color: color.inkSoft }}>{label}</Text>
      </Text>
    </View>
  );
}

export function DailyDashboard({ d }: { d: Daily }) {
  const { t, locale } = useI18n();
  const c = d.counts;
  return (
    <Card testID="daily-dashboard">
      <Eyebrow>{t.todayTitle}</Eyebrow>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', margin: -4, marginTop: space(2) }}>
        <Tile testID="d-unread" n={c.unreadMessages} label={t.dUnread} onPress={() => router.push('/messages')} />
        <Tile testID="d-referrals" n={c.referralsAwaiting} label={t.dReferrals} onPress={() => router.push('/business/referrals')} />
        <Tile testID="d-matches" n={c.newMatches} label={t.dMatches} onPress={() => router.push('/discover')} />
        <Tile testID="d-tasks" n={c.outstandingTasks} label={t.dTasks} onPress={() => router.push('/business/crm')} />
        <Tile testID="d-inquiries" n={c.newInquiries} label={t.dInquiries} onPress={() => router.push('/business/inquiries')} />
        <Tile testID="d-grants" n={c.savedGrants} label={t.dGrants} onPress={() => router.push('/business/grant-leads')} />
      </View>
      {d.referrals.some(r => r.needsYou) ? <>
        <H2>{t.referralsTitle}</H2>
        {d.referrals.filter(r => r.needsYou).map(r => <P key={r.id} testID="d-referral" onPress={() => router.push('/business/referrals')}>{t.needsYou}: {r.other} · {r.summary}</P>)}
      </> : null}
      {d.tasks.length ? <>
        <H2>{t.tasksTitle}</H2>
        {d.tasks.map(k => <P key={k.kind + k.id} testID="d-task" style={k.overdue ? { color: color.danger } : undefined}
          onPress={() => k.kind === 'grant' && k.projectId ? router.push(`/business/grant/${k.projectId}`) : router.push('/business/crm')}>
          {k.title}{k.dueAt || k.dueOn ? ` · ${day((k.dueAt || k.dueOn)!, locale)}` : ''}</P>)}
      </> : null}
      {d.matches.length ? <>
        <H2>{t.matchesTitle}</H2>
        {d.matches.map(m => <P key={m.businessId} testID="d-match" onPress={() => router.push(`/m/${m.slug}`)}>{m.name}{m.city ? ` · ${m.city}` : ''} · {m.why}</P>)}
      </> : null}
      {d.marketplace.inquiries.length ? <>
        <H2>{t.inquiriesTitle}</H2>
        {d.marketplace.inquiries.map(i => <P key={i.id} muted>{i.listing} · {i.from} · {day(i.at, locale)}</P>)}
      </> : null}
      <P muted style={{ fontSize: 12 }}>{d.note}</P>
      <Button small kind="line" title={t.weeklyOpen} onPress={() => router.push('/business/weekly')} testID="d-weekly" />
    </Card>
  );
}
