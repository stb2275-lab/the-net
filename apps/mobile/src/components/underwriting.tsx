import React from 'react';
import { router } from 'expo-router';
import { Text, View } from 'react-native';
import { P, Card, H2 } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { longDay } from '../lib/format';
import { catLabel } from '../lib/academy';

// Website RR-197 (sponsor plan item 6): program underwriting. A sponsor puts its name behind the Incubator, one Academy category or the
// Tax Credit Workforce program for a term the office records. The program page names the sponsor while the term runs, and the sponsor sees
// what the program did during the term, counted from THE NET records. The office records and withdraws terms on the website.
export type Underwriter = { program: string; academyCategory: string | null; name: string; slug: string | null; endsOn: string };
type Term = { id: string; program: string; academyCategory: string | null; startsOn: string; endsOn: string; note: string | null; status: string };
type Report = { startsOn: string; endsOn: string; ended: boolean; measures: Record<string, number> };

export function useUnderwriters(program: 'incubator' | 'academy' | 'workforce') {
  return useLoad(() => api<{ underwriters: Underwriter[] }>(`/v1/spotlight/sponsors/underwriters?program=${program}`, { auth: false }).then(r => r.underwriters).catch(() => []), [], `underwriters-${program}`);
}

/** "The Incubator is underwritten by <sponsor> through <Month D, YYYY>." The sponsor's name opens its member page. */
export function UnderwriterLine({ u, what }: { u: Underwriter | undefined; what: string }) {
  const { t, locale } = useI18n();
  if (!u) return null;
  const [pre, post] = t.uwLine.replace('{what}', what).replace('{date}', longDay(u.endsOn, locale)).split('{name}');
  const name = u.slug
    ? <Text accessibilityRole="link" onPress={() => router.push(`/m/${u.slug}`)} style={{ fontWeight: '700', textDecorationLine: 'underline' }} testID="program-underwriter-name">{u.name}</Text>
    : <Text style={{ fontWeight: '700' }} testID="program-underwriter-name">{u.name}</Text>;
  return <P muted style={{ fontSize: 13 }} testID="program-underwriter">{pre}{name}{post}</P>;
}

export function ProgramUnderwriter({ program }: { program: 'incubator' | 'workforce' }) {
  const { t } = useI18n();
  const { data } = useUnderwriters(program);
  return <UnderwriterLine u={(data ?? [])[0]} what={program === 'incubator' ? t.uwIncubator : t.uwWorkforce} />;
}

function TermReport({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { data } = useLoad(() => api<{ report: Report }>(`/v1/spotlight/sponsors/underwritings/${id}/report`).then(r => r.report).catch(() => null), [id]);
  if (!data) return null;
  return (
    <View testID="uw-report" style={{ marginTop: 6 }}>
      <P muted style={{ fontSize: 13 }}>{`${data.ended ? t.uwEnded : t.uwSoFar} ${t.uwCounted.replace('{a}', longDay(data.startsOn, locale)).replace('{b}', longDay(data.endsOn, locale))}`}</P>
      {Object.entries(data.measures).map(([k, v]) => <P key={k} style={{ fontSize: 14 }} testID="uw-measure">{`${tx[`uwM_${k}`] ?? k}: ${v}`}</P>)}
    </View>
  );
}

/** "Programs you underwrite" on the sponsor's Sponsorship screen; hidden when the business has no term. */
export function UnderwritingSide({ businessId }: { businessId: string }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { data } = useLoad(() => api<{ underwritings: Term[] }>(`/v1/spotlight/sponsors/underwritings?businessId=${businessId}`).then(r => r.underwritings).catch(() => []), [businessId]);
  if (!data?.length) return null;
  const what = (x: Term) => x.program === 'academy' && x.academyCategory ? t.uwAcademy.replace('{c}', catLabel(t, x.academyCategory)) : tx[`uwP_${x.program}`] ?? x.program;
  return (
    <View testID="uw-mine">
      <H2>{t.uwMineTitle}</H2>
      <P muted style={{ fontSize: 13 }}>{t.uwMineNote}</P>
      {data.map(x => <Card key={x.id} testID="uw-term">
        <P style={{ fontWeight: '700' }}>{`${what(x)} · ${t.uwRange.replace('{a}', longDay(x.startsOn, locale)).replace('{b}', longDay(x.endsOn, locale))} · ${x.status === 'active' ? t.uwActive : t.uwWithdrawn}`}</P>
        {x.note ? <P muted style={{ fontSize: 13 }}>{x.note}</P> : null}
        {x.status === 'active' ? <TermReport id={x.id} /> : null}
      </Card>)}
    </View>
  );
}
