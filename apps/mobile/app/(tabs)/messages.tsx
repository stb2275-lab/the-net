import React from 'react';
import { router } from 'expo-router';
import { Screen, H1, P, ListItem, LoadState, Button } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { dateTime } from '../../src/lib/format';

type Conv = { id: string; kind: string; title: string | null; lastMessageAt: string | null; unread: number; members: { id: string; name: string }[] };

export default function MessagesTab() {
  const { t, locale } = useI18n();
  const { me } = useSession();
  // Message bodies are never cached on the phone, so this list is loaded live only.
  const { data, error, loading, reload } = useLoad(() => me ? api<{ conversations: Conv[] }>('/v1/messages/conversations').then(r => r.conversations) : Promise.resolve([] as Conv[]), [me?.user.id]);
  const office = useLoad(() => me ? api<{ messages: { unread: boolean }[] }>('/v1/admin-messages/inbox').then(r => r.messages.filter(m => m.unread).length) : Promise.resolve(0), [me?.user.id]);
  if (!me) return <Screen><H1>{t.messagesTitle}</H1><P muted>{t.errorSignIn}</P><Button title={t.signIn} onPress={() => router.push('/sign-in')} /></Screen>;
  return (
    <Screen testID="messages" refreshing={loading} onRefresh={() => { reload(); office.reload(); }}>
      <H1>{t.messagesTitle}</H1>
      <ListItem testID="office-link" title={t.officeTitle} subtitle={office.data ? `${office.data} ${t.unread}` : null} onPress={() => router.push('/office')} />
      <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
      {data && !data.length ? <P muted>{t.noConversations}</P> : null}
      {data?.map(c => <ListItem key={c.id} testID="conversation-row" title={c.title || c.members.map(m => m.name).join(', ') || t.messagesTitle}
        subtitle={[c.lastMessageAt ? dateTime(c.lastMessageAt, locale) : null, c.unread ? `${c.unread} ${t.unread}` : null].filter(Boolean).join(' · ')}
        onPress={() => router.push({ pathname: '/conversation/[id]', params: { id: c.id, title: c.title || c.members.map(m => m.name).join(', ') } })} />)}
    </Screen>
  );
}
