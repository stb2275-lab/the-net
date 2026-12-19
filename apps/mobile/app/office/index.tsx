import React from 'react';
import { router } from 'expo-router';
import { Screen, H1, P, ListItem, LoadState } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { withMember } from '../../src/components/membergate';
import { dateTime } from '../../src/lib/format';

export type OfficeMsg = { id: string; subject: string; sentAt: string; lastReplyAt: string | null; unread: boolean };

// Messages THE NET office sends to members from the CRM. Bodies are sealed on the server and never cached on the phone.
function OfficeInbox() {
  const { t, locale } = useI18n();
  const { me } = useSession();
  const { data, error, loading, reload } = useLoad(() => api<{ messages: OfficeMsg[] }>('/v1/admin-messages/inbox').then(r => r.messages), [me?.user.id]);
  return (
    <Screen testID="office" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <H1>{t.officeTitle}</H1>
      <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
      {data && !data.length ? <P muted testID="office-empty">{t.officeEmpty}</P> : null}
      {data?.map(m => <ListItem key={m.id} testID="office-row" title={(m.unread ? '● ' : '') + m.subject}
        subtitle={[dateTime(m.sentAt, locale), m.unread ? t.unreadOne : null, m.lastReplyAt ? `${t.officeYouReplied} ${dateTime(m.lastReplyAt, locale)}` : null].filter(Boolean).join(' · ')}
        onPress={() => router.push({ pathname: '/office/[id]', params: { id: m.id } })} />)}
    </Screen>
  );
}

// Click test P2-M02: signed out, the office inbox asks the visitor to sign in like the My Business screens, without calling the inbox.
export default withMember(OfficeInbox, false);
