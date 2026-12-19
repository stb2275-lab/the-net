import React from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { Screen, H1, H2, P, Card, Button, Eyebrow, LoadState } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { day } from '../../src/lib/format';
import { cohortStatus, type Overview } from '../../src/lib/incubator';
import { ProgramUnderwriter } from '../../src/components/underwriting';

// Website RR-188: the public Incubator page, the same records and wording as the website's /incubator (GET /v1/incubator/overview).
// Applying happens on the member's Incubator page so it is tied to an account; a visitor signs in or creates an account first.
export default function Incubator() {
  const { t, locale } = useI18n();
  const { me } = useSession();
  const { data, error, loading, offline, reload } = useLoad(() => api<Overview>('/v1/incubator/overview', { auth: false }), [], 'incubator-overview');
  const o = data ?? { cohorts: [], mentors: [], graduates: 0 };
  const steps: [string, string][] = [[t.inStep1, t.inStep1d], [t.inStep2, t.inStep2d], [t.inStep3, t.inStep3d]];
  return (
    <Screen testID="incubator" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Eyebrow>{t.inEyebrow}</Eyebrow>
      <H1>{t.inTitle}</H1>
      <P muted>{t.inLede}</P>
      <ProgramUnderwriter program="incubator" />
      <View testID="incubator-how">{steps.map(([h, d]) => <Card key={h} testID="incubator-step"><P style={{ fontWeight: '700' }}>{h}</P><P style={{ fontSize: 14 }}>{d}</P></Card>)}</View>
      <P muted style={{ fontSize: 13 }} testID="incubator-free">{t.inFree}</P>
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      <H2>{t.inCohorts}</H2>
      {data && !o.cohorts.length ? <P muted testID="incubator-no-cohort">{t.inNoCohort}</P> : null}
      {o.cohorts.map(c => <Card key={c.id} testID="incubator-cohort">
        <P style={{ fontWeight: '700' }}>{`${c.name} · ${cohortStatus(t, c.status)}`}</P>
        <P muted style={{ fontSize: 13 }} testID="incubator-cohort-dates">{t.ipDates.replace('{a}', day(c.startsOn, locale)).replace('{b}', day(c.endsOn, locale)) + (c.capacity ? ` · ${t.inSeats.replace('{n}', String(Math.max(c.capacity - c.enrolled, 0))).replace('{c}', String(c.capacity))}` : '')}</P>
        {c.description ? <P style={{ fontSize: 14 }}>{c.description}</P> : null}
        {c.track.length ? <><P style={{ fontSize: 13, fontWeight: '700' }}>{t.inCover}</P>{c.track.map((x, i) => <P key={i} style={{ fontSize: 13 }} testID="incubator-track">{`${i + 1}. ${x}`}</P>)}</> : null}
        <P muted style={{ fontSize: 13 }}>{t.inToGraduate.replace('{p}', String(c.attendanceRequired))}</P>
      </Card>)}
      <H2>{t.inMentors}</H2>
      {data && !o.mentors.length ? <P muted>{t.inNoMentors}</P> : null}
      {o.mentors.map(m => <Card key={m.id} testID="incubator-mentor"><P style={{ fontWeight: '700' }}>{m.name}</P>{m.business ? <P muted style={{ fontSize: 13 }}>{m.business}</P> : null}<P style={{ fontSize: 13 }}>{m.expertise.join(', ')}</P></Card>)}
      <Card testID="incubator-volunteer">
        <P style={{ fontWeight: '700' }}>{t.inVolTitle}</P>
        <P style={{ fontSize: 14 }}>{t.inVolBody}</P>
        <Button small kind="line" title={t.inVolBtn} onPress={() => router.push(me ? '/business/incubator?tab=mentor' : '/sign-in')} testID="incubator-volunteer-btn" />
      </Card>
      {o.graduates ? <P muted style={{ fontSize: 13 }} testID="incubator-grads">{o.graduates === 1 ? t.inGradsOne : t.inGradsMany.replace('{n}', String(o.graduates))}</P> : null}
      <H2>{t.inApply}</H2>
      <Card testID="incubator-apply">
        <P>{me ? t.inSignedIn : t.inSignedOut}</P>
        <Button kind="gold" title={me ? t.inApplyBtn : t.inSignInBtn} onPress={() => router.push(me ? '/business/incubator?tab=apply' : '/sign-in')} testID="incubator-apply-btn" />
      </Card>
    </Screen>
  );
}
