import React from 'react';
import { View } from 'react-native';
import { Screen, P, H2, Card, LoadState } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { dateTime } from '../../src/lib/format';
import { withMember } from '../../src/components/membergate';

type Count = number | string;
type Row = { industryId: number; industry: string; members: Count; listings: Count; openJobs: Count; openQuotes: Count; upcomingEvents: Count };

// Industry reports, the same live member records as the website's /portal/reports (/v1/ecosystem/industry-report).
// Counts from 1 to 2 come from the API as "fewer than 3"; nothing is estimated.
function IndustryReports() {
  const { t, locale } = useI18n();
  const { data, error, loading, offline, reload } = useLoad(() => api<{ generatedAt: string; suppression: string; industries: Row[] }>('/v1/ecosystem/industry-report'), [], 'industry-report');
  const rows = data?.industries ?? [];
  const num = (x: Count) => (typeof x === 'number' ? x : 0);
  const show = (x: Count) => (typeof x === 'number' ? String(x) : t.irFewer);
  const total = (k: keyof Row) => rows.reduce((s, x) => s + num(x[k] as Count), 0);
  return (
    <Screen testID="industry-reports" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <P muted style={{ fontSize: 13 }}>{t.irLede}</P>
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data ? <>
        <Card testID="ir-totals">
          <P testID="ir-total-industries">{`${t.irIndustries}: ${rows.length}`}</P>
          <P testID="ir-total-members">{`${t.irMembers}: ${total('members')}`}</P>
          <P testID="ir-total-listings">{`${t.irListings}: ${total('listings')}`}</P>
          <P testID="ir-total-events">{`${t.irEvents}: ${total('upcomingEvents')}`}</P>
        </Card>
        {!rows.length ? <Card testID="ir-empty"><H2>{t.irEmptyTitle}</H2><P muted>{t.irEmpty}</P></Card> : <>
          <H2>{t.irByIndustry}</H2>
          {rows.map(x => (
            <Card key={x.industryId} testID="ir-row">
              <View testID="ir-industry"><H2>{x.industry}</H2></View>
              <P testID="ir-row-counts" style={{ fontSize: 14 }}>{[`${t.irColMembers}: ${show(x.members)}`, `${t.irColListings}: ${show(x.listings)}`, `${t.irColJobs}: ${show(x.openJobs)}`, `${t.irColQuotes}: ${show(x.openQuotes)}`, `${t.irColEvents}: ${show(x.upcomingEvents)}`].join('\n')}</P>
            </Card>))}
          <P muted style={{ fontSize: 13 }} testID="ir-prepared">{`${t.irPrepared} ${dateTime(data.generatedAt, locale)}. ${t.irSuppression}`}</P>
        </>}
      </> : null}
    </Screen>
  );
}

export default withMember(IndustryReports, false);
