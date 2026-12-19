import React from 'react';
import { Linking } from 'react-native';
import { router } from 'expo-router';
import { Notice, Row, Button } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';
import { WEB_URL } from '../lib/config';

// Website RR-194 (click test W-12): a signed-out visitor sees how many upcoming events are open to members only (a count, never titles,
// GET /v1/events/members-only-count), so the calendar does not read as empty. Signed in, the events themselves are listed.
export function useMembersOnlyCount() {
  const { me } = useSession();
  const { data } = useLoad(() => me ? Promise.resolve(0) : api<{ count: number }>('/v1/events/members-only-count', { auth: false }).then(r => r.count).catch(() => 0), [me?.user.id], 'members-only-count-' + (me?.user.id ?? 'guest'));
  return me ? 0 : data ?? 0;
}

export function MembersOnlyLine({ count }: { count: number }) {
  const { t } = useI18n();
  if (!count) return null;
  return <>
    <Notice tone="info" testID="members-only-events">{count === 1 ? t.ckMembersOnly1 : t.ckMembersOnlyN.replace('{n}', String(count))}</Notice>
    <Row style={{ marginBottom: 12 }}>
      <Button small kind="gold" title={t.ckJoin} onPress={() => Linking.openURL(`${WEB_URL}/join`)} testID="members-only-join" />
      <Button small kind="line" title={t.signIn} onPress={() => router.push('/sign-in')} testID="members-only-sign-in" />
    </Row>
  </>;
}
