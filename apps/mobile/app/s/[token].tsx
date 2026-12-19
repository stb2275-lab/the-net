import React, { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, P, Button, Notice, Card } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useI18n } from '../../src/lib/i18n';
import { parseLink, routeFor } from '../../src/lib/links';

// A member's tracked share link (website /s/<token>). The API counts the click and names the approved destination.
// A destination on THE NET opens its phone screen; any other https page opens in the browser. A withdrawn item's link goes nowhere.
export default function SharedLink() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { t } = useI18n();
  const [dead, setDead] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!/^[A-Za-z0-9_-]{16}$/.test(String(token ?? ''))) { setDead(true); return; }
    api<{ url: string }>(`/v1/share-kit/go/${token}`, { auth: false }).then(r => {
      if (!/^https:\/\//.test(r.url)) { setDead(true); return; }
      const target = parseLink(r.url);
      if (target) { router.replace(routeFor(target) as never); return; }
      setUrl(r.url); Linking.openURL(r.url).catch(() => null);
    }).catch(() => setDead(true));
  }, [token]);
  return (
    <Screen testID="shared-link" edges={['bottom']}>
      {dead ? <>
        <Notice testID="shared-link-dead">{t.slDead}</Notice>
        <Button kind="line" title={t.slHome} onPress={() => router.replace('/')} testID="shared-link-home" />
      </> : url ? <Card testID="shared-link-open">
        <P>{t.slOpened}</P>
        <P muted selectable style={{ fontSize: 13 }} testID="shared-link-url">{url}</P>
        <Button kind="line" title={t.slOpenAgain} onPress={() => Linking.openURL(url)} testID="shared-link-again" />
      </Card> : <P muted>{t.loading}</P>}
    </Screen>
  );
}
