import React, { useState } from 'react';
import { View } from 'react-native';
import { Card, H2, P, ListItem, LoadState, Button } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';

type Results = { visits: number; visitsLast7Days: number; registrations: number; registered: number; checkedIn: number; attendancePct: number | null;
  registeredFromVisitsPct: number | null; waitlisted: number; pendingPayment: number; canceled: number; followUpConsent: number; fromPartners: number; guests: number };

// Event results for the host (website RR-156, S25-0305): GET /v1/events/:id/analytics, the same figures as the portal Events panel.
// Page visits count one per visitor per Central day; the host's own people and bots are not counted.
export function EventResults({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const [more, setMore] = useState(false);
  const { data, error, loading, offline, reload } = useLoad(() => api<Results>(`/v1/events/${id}/analytics`), [id], `event-results-${id}`);
  const n = (v: number) => v.toLocaleString(locale === 'es' ? 'es-US' : 'en-US');
  const pc = (v: number | null) => (v == null ? t.evrNotYet : `${v.toLocaleString(locale === 'es' ? 'es-US' : 'en-US')}%`);
  return (
    <Card testID="event-results">
      <H2>{t.evrTitle}</H2>
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data ? <>
        <View testID="event-results-figures">
          <ListItem testID="evr-visits" title={`${t.evrVisits}: ${n(data.visits)}`} />
          <ListItem testID="evr-registered" title={`${t.evrRegistered}: ${n(data.registered)}`} />
          <ListItem testID="evr-checked-in" title={`${t.evrCheckedIn}: ${n(data.checkedIn)}`} />
          <ListItem testID="evr-attendance" title={`${t.evrAttendance}: ${pc(data.attendancePct)}`} />
        </View>
        <Button small kind="line" title={more ? t.evrLess : t.evrMore} onPress={() => setMore(!more)} testID="event-results-more" />
        {more ? <><P style={{ fontSize: 13 }} testID="event-results-detail">{[
          `${n(data.visitsLast7Days)} ${t.evrLast7}`, `${pc(data.registeredFromVisitsPct)} ${t.evrFromVisits}`, `${n(data.waitlisted)} ${t.evrWaitlist}`,
          ...(data.pendingPayment ? [`${n(data.pendingPayment)} ${t.evrPending}`] : []), `${n(data.canceled)} ${t.evrCanceled}`, `${n(data.followUpConsent)} ${t.evrFollowUp}`,
          `${n(data.fromPartners)} ${t.evrPartners}`, `${n(data.guests)} ${t.evrGuests}`].join(' · ')}</P>
        <P muted style={{ fontSize: 13 }} testID="event-results-defs">{`${t.evrDefVisits} ${t.evrDefAttendance} ${t.evrDefFromVisits}`}</P></> : null}
      </> : null}
    </Card>
  );
}
