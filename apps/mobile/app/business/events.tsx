import React from 'react';
import { Screen, P, LoadState } from '../../src/components/ui';
import { EventCard } from '../../src/components/blocks';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import type { EventRow } from '../../src/lib/types';
import { withMember } from '../../src/components/membergate';

function MyEvents() {
  const { t } = useI18n();
  const { data, error, loading, offline, reload } = useLoad(() => api<{ events: EventRow[] }>('/v1/events?mine=true&limit=60').then(r => r.events), [], 'my-events');
  return (
    <Screen testID="my-events" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data && !data.length ? <P muted>{t.noEvents}</P> : null}
      {data?.map(e => <EventCard key={e.id} e={e} />)}
    </Screen>
  );
}

export default withMember(MyEvents, false);
