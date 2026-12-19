import React from 'react';
import { Screen, H1, H2, P, Card, ListItem, LoadState, Notice } from '../../src/components/ui';
import { PageIntro } from '../../src/components/pageintro';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { day, money } from '../../src/lib/format';
import type { Strings } from '../../src/lib/strings';
import { withMember } from '../../src/components/membergate';

type Weekly = { from: string; to: string; note: string; engagement: Record<string, number>; introductions: Record<string, number>; opportunities: Record<string, number> };

const ROWS: [keyof Weekly, string, keyof Strings][] = [
  ['engagement', 'postsPublished', 'wPosts'], ['engagement', 'reactionsReceived', 'wReactions'], ['engagement', 'commentsReceived', 'wComments'],
  ['engagement', 'sharesGiven', 'wSharesGiven'], ['engagement', 'sharesReceived', 'wSharesReceived'],
  ['introductions', 'requested', 'wIntroReq'], ['introductions', 'receivedAsTarget', 'wIntroTarget'], ['introductions', 'askedToConnect', 'wIntroConnector'],
  ['introductions', 'oneToOnesHeld', 'wOneHeld'], ['introductions', 'oneToOnesScheduled', 'wOneSched'],
  ['opportunities', 'referralsSent', 'wRefSent'], ['opportunities', 'referralsReceived', 'wRefRecv'], ['opportunities', 'storefrontInquiries', 'wInquiries'],
  ['opportunities', 'exchangeResponses', 'wExchange'], ['opportunities', 'grantOpportunitiesSaved', 'wGrants'], ['opportunities', 'contractOpportunitiesAdded', 'wContracts'],
  ['opportunities', 'revenueReported', 'wRevenue'],
];

// Weekly business development report from GET /v1/dashboard/weekly: counts of the business's own records for the last seven days.
function WeeklyScreen() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const { data, error, loading, reload } = useLoad(() => business ? api<Weekly>(`/v1/dashboard/weekly?businessId=${business.id}`) : Promise.resolve(null), [business?.id]);
  const section = (k: 'engagement' | 'introductions' | 'opportunities', title: string) => <Card key={k}>
    <H2>{title}</H2>
    {ROWS.filter(r => r[0] === k).map(([g, f, label]) => <ListItem key={f} testID={'w-' + f} title={t[label] as string}
      right={<P style={{ fontWeight: '800' }}>{f === 'revenueReported' ? money(data![g as 'opportunities'][f], locale) : String(data![g as 'opportunities'][f])}</P>} />)}
  </Card>;
  return (
    <Screen testID="weekly" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <H1>{t.weeklyTitle}</H1>
      <PageIntro k="weekly" />
      {!business ? <Notice>{t.noBusiness}</Notice> : null}
      <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
      {data ? <>
        <P muted>{day(data.from, locale)} – {day(data.to, locale)}</P>
        {section('engagement', t.engagement)}
        {section('introductions', t.introductions)}
        {section('opportunities', t.opportunities)}
        <P muted style={{ fontSize: 12 }}>{data.note}</P>
      </> : null}
    </Screen>
  );
}

export default withMember(WeeklyScreen, true);
