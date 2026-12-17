import React from 'react';
import { router } from 'expo-router';
import { Screen, P, ListItem, LoadState, Button } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { dateTime } from '../../src/lib/format';
import { parseLink, routeFor } from '../../src/lib/links';
import { WEB_URL } from '../../src/lib/config';

type N = { id: string; title: string; body: string | null; link: string | null; createdAt: string; readAt: string | null };

export default function Notifications() {
  const { t, locale } = useI18n();
  const { data, error, loading, reload } = useLoad(() => api<{ notifications: N[] }>('/v1/notifications?limit=100').then(r => r.notifications), []);
  const open = async (n: N) => {
    await api('/v1/notifications/read', { body: { ids: [n.id] } }).catch(() => null);
    const target = n.link ? parseLink(n.link.startsWith('/') ? WEB_URL + n.link : n.link) : null;
    if (target) router.push(routeFor(target) as never); else reload();
  };
  return (
    <Screen testID="notifications" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      {data?.some(n => !n.readAt) ? <Button small kind="line" title={t.markAllRead} onPress={async () => { await api('/v1/notifications/read', { body: { all: true } }); reload(); }} /> : null}
      <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
      {data && !data.length ? <P muted>{t.noNotifications}</P> : null}
      {data?.map(n => <ListItem key={n.id} testID="notification-row" title={(n.readAt ? '' : '● ') + n.title} subtitle={[n.body, dateTime(n.createdAt, locale)].filter(Boolean).join(' · ')} onPress={() => open(n)} />)}
    </Screen>
  );
}
