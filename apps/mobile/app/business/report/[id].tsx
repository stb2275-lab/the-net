import React from 'react';
import { Linking } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Screen, H1, H2, P, Card, Button, LoadState, Eyebrow, ListItem } from '../../../src/components/ui';
import { api } from '../../../src/lib/api';
import { useLoad } from '../../../src/lib/useLoad';
import { useI18n } from '../../../src/lib/i18n';
import { WEB_URL } from '../../../src/lib/config';
import { withMember } from '../../../src/components/membergate';

type Report = { id: string; title: string; period: string; from: string; to: string; sections: { title: string; rows: [string, string][]; note?: string }[]; actions: string[]; definitions: [string, string][]; method: string };

// A monthly report as sent to this member, section by section. The PDF copy is on the website.
function MonthlyReport() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useI18n();
  const { data, error, loading, offline, reload } = useLoad(() => api<{ report: Report }>(`/v1/monthly-reports/${id}`).then(r => r.report), [id], 'report-' + id);
  return (
    <Screen testID="report" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data ? <>
        <H1>{data.title}</H1>
        <Eyebrow>{`${data.from} – ${data.to}`}</Eyebrow>
        {data.sections.map(s => <Card key={s.title} testID="report-section">
          <H2>{s.title}</H2>
          {s.rows.map(([k, v]) => <ListItem key={k} title={v} subtitle={k} />)}
          {s.note ? <P muted style={{ fontSize: 13 }}>{s.note}</P> : null}
        </Card>)}
        {data.actions.length ? <Card>{data.actions.map((x, i) => <P key={i}>{x}</P>)}</Card> : null}
        {data.definitions.map(([k, v]) => <P key={k} muted style={{ fontSize: 13 }}>{`${k}: ${v}`}</P>)}
        <P muted style={{ fontSize: 13 }}>{data.method}</P>
        <Button kind="line" title={t.openOnWebsite} onPress={() => Linking.openURL(`${WEB_URL}/portal/monthly-reports?id=${data.id}`)} />
      </> : null}
    </Screen>
  );
}

export default withMember(MonthlyReport, false);
