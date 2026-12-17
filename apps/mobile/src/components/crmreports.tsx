import React from 'react';
import { router } from 'expo-router';
import { View } from 'react-native';
import { P, H2, Card, Eyebrow, Row, Button } from './ui';
import { useI18n } from '../lib/i18n';
import { money, day } from '../lib/format';

export type CrmReports = {
  taskAging: { bucket: string; n: number }[]; leadSources: { source: string; n: number }[];
  forecast: { currency: string; openDeals: number; openValueCents: number; weightedCents: number }[];
  winRate: number | null; won: number; lost: number; medianFirstResponseHours: number | null;
  retention: { customers: number; repeatCustomers: number; repeatRate: number | null; earlierCustomers: number; retained: number; retentionRate: number | null; lapsed: number;
    lapsedCustomers: { contactId: string; name: string; wins: number; lastWonAt: string }[]; renewals: { renewed: number; notRenewed: number; open: number; renewalRate: number | null } };
  definitions: Record<string, string>;
};
const BUCKETS = ['0-6 days', '7-29 days', '30+ days'] as const;
const DEFS = ['customers', 'repeatRate', 'retentionRate', 'lapsed', 'renewalRate', 'winRate', 'weightedCents', 'medianFirstResponseHours'];

function Stat({ n, label, testID }: { n: string | number; label: string; testID?: string }) {
  return <Card testID={testID} style={{ flexGrow: 1, flexBasis: '45%' }}><P style={{ fontSize: 22, fontWeight: '700' }}>{String(n)}</P><P muted style={{ fontSize: 13 }}>{label}</P></Card>;
}

/** CRM reports, the same as the website's /portal/crm?tab=reports (RR-84): lead conversion, follow-up activity, deal value estimates and customer retention. Owners, managers and finance. */
export function ReportsTab({ d }: { d: CrmReports }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const pct = (v: number | null) => v == null ? t.rpNone : `${v}%`;
  const rt = d.retention;
  return (
    <View testID="crm-reports">
      <H2>{t.rpConversion}</H2>
      <Row style={{ flexWrap: 'wrap' }}>
        <Stat n={pct(d.winRate)} label={t.rpWinRate} testID="rp-winrate" /><Stat n={d.won} label={t.rpWon} /><Stat n={d.lost} label={t.rpLost} />
      </Row>
      <Card testID="rp-sources"><Eyebrow>{t.rpBySource}</Eyebrow>
        {d.leadSources.length ? d.leadSources.map(s => <P key={s.source} testID="rp-source">{`${tx[`src_${s.source}`] ?? s.source}: ${s.n}`}</P>) : <P muted>{t.rpNoContacts}</P>}</Card>
      <H2>{t.rpFollowUp}</H2>
      <Row style={{ flexWrap: 'wrap' }}>
        {BUCKETS.map(b => <Stat key={b} n={d.taskAging.find(x => x.bucket === b)?.n ?? 0} label={tx[`rpAge_${b.replace(/[^0-9]+/g, '_')}`]!} testID="rp-aging" />)}
        <Stat n={d.medianFirstResponseHours == null ? t.rpNone : `${d.medianFirstResponseHours} h`} label={t.rpMedian} testID="rp-median" />
      </Row>
      <H2>{t.rpValue}</H2>
      <Card testID="rp-forecast">
        {d.forecast.length ? d.forecast.map(f => <P key={f.currency}>{`${f.openDeals} ${t.rpOpenDeals} (${f.currency.toUpperCase()}): ${money(f.openValueCents, locale)} ${t.rpOpen}, ${money(f.weightedCents, locale)} ${t.rpWeighted}`}</P>) : <P muted>{t.rpNoOpen}</P>}
        <P muted style={{ fontSize: 13 }}>{t.rpEstimates}</P>
      </Card>
      <H2>{t.rpRetention}</H2>
      <Row style={{ flexWrap: 'wrap' }}>
        <Stat n={rt.customers} label={t.rpCustomers} testID="rp-customers" />
        <Stat n={pct(rt.repeatRate)} label={`${t.rpRepeat} (${rt.repeatCustomers})`} testID="rp-repeat" />
        <Stat n={pct(rt.retentionRate)} label={`${t.rpRetained} (${rt.retained} ${t.rpOf} ${rt.earlierCustomers})`} testID="rp-retained" />
        <Stat n={rt.lapsed} label={t.rpLapsed} testID="rp-lapsed" />
      </Row>
      <Card testID="rp-lapsed-list"><Eyebrow>{t.rpLapsed}</Eyebrow>
        {rt.lapsedCustomers.length ? rt.lapsedCustomers.map(c => <View key={c.contactId} style={{ marginBottom: 6 }}>
          <Button small kind="line" title={c.name} onPress={() => router.push(`/business/contact/${c.contactId}`)} testID="lapsed-customer" />
          <P muted style={{ fontSize: 13 }}>{`${c.wins} ${c.wins === 1 ? t.rpWonDeal : t.rpWonDeals}, ${t.rpLast} ${day(c.lastWonAt, locale)}`}</P>
        </View>) : <P muted>{t.rpNoLapsed}</P>}
      </Card>
      <Card testID="rp-renewals"><Eyebrow>{t.rpRenewals}</Eyebrow>
        <P>{`${t.rpRenewed}: ${rt.renewals.renewed}`}</P><P>{`${t.rpNotRenewed}: ${rt.renewals.notRenewed}`}</P>
        <P>{`${t.rpOpenRenewals}: ${rt.renewals.open}`}</P><P testID="rp-renewal-rate">{`${t.rpRenewalRate}: ${pct(rt.renewals.renewalRate)}`}</P>
        <P muted style={{ fontSize: 13 }}>{t.rpRenewalsNote}</P>
      </Card>
      <Card testID="rp-definitions"><Eyebrow>{t.rpHow}</Eyebrow>
        {DEFS.filter(k => d.definitions[k]).map(k => <P key={k} style={{ fontSize: 13 }}>{`${tx[`rpName_${k}`]}: ${locale === 'es' ? tx[`rpDef_${k}`] : d.definitions[k]}`}</P>)}
      </Card>
    </View>
  );
}
