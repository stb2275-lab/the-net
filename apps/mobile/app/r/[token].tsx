import React, { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, P, Button, Notice } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useI18n } from '../../src/lib/i18n';

// A partner's referral link for an event (website /r/<token>). The API counts the click and names the event; the event page
// then carries the link into registration, so the partner's link is credited, as on the website.
export default function PartnerLink() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { t } = useI18n();
  const [dead, setDead] = useState(false);
  useEffect(() => {
    if (!/^[A-Za-z0-9_-]{16}$/.test(String(token ?? ''))) { setDead(true); return; }
    api<{ eventId: string }>(`/v1/event-partners/go/${token}`, { auth: false })
      .then(r => router.replace(`/events/${r.eventId}?ref=${token}`))
      .catch(() => setDead(true));
  }, [token]);
  return (
    <Screen testID="partner-link" edges={['bottom']}>
      {dead ? <>
        <Notice testID="partner-link-dead">{t.epLinkDead}</Notice>
        <Button kind="line" title={t.epSeeEvents} onPress={() => router.replace('/events')} testID="partner-link-events" />
      </> : <P muted>{t.loading}</P>}
    </Screen>
  );
}
