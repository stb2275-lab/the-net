import React from 'react';
import { Linking } from 'react-native';
import { router } from 'expo-router';
import { Screen, H1, H2, P, Card, Button, LoadState, Eyebrow } from '../src/components/ui';
import { api } from '../src/lib/api';
import { useLoad } from '../src/lib/useLoad';
import { useI18n } from '../src/lib/i18n';
import { useSession } from '../src/lib/session';
import { WEB_URL } from '../src/lib/config';
import { SponsoredSlot } from '../src/components/sponsored';

// Industry communities for every visitor, the same as the website's public /communities (GET /v1/communities/public, website RR-100).
// Members open a community's page; visitors are sent to sign in or to apply.
type C = { slug: string; name: string; description: string | null; industries: string[]; members: number };

export default function PublicCommunities() {
  const { t } = useI18n();
  const { me } = useSession();
  const { data, error, loading, reload } = useLoad(() => api<{ communities: C[] }>('/v1/communities/public', { auth: false }).then(r => r.communities), [], 'communities-public');
  return (
    <Screen testID="public-communities" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Eyebrow>{t.pubCmEyebrow}</Eyebrow>
      <H1>{t.pubCmTitle}</H1>
      <P muted>{t.pubCmLede}</P>
      {(loading || error) && !data ? <LoadState loading={loading} error={error} onRetry={reload} hasData={false} /> : null}
      {data && !data.length ? <Card testID="pub-cm-none"><H2>{t.pubCmNone}</H2><P muted>{t.pubCmNoneNote}</P></Card> : null}
      {data?.map(c => (
        <Card key={c.slug} testID="pub-community">
          <H2>{c.name}</H2>
          <P muted style={{ fontSize: 13 }}>{c.industries.join(', ')}</P>
          {c.description ? <P style={{ fontSize: 14 }}>{c.description}</P> : null}
          <P style={{ fontSize: 13 }}>{c.members === 1 ? t.pubOneMember : `${c.members} ${t.pubMembers}`}</P>
          <Button small kind="line" title={me ? t.pubCmOpen : t.pubSignIn} onPress={() => router.push(me ? `/business/community/${c.slug}` : '/sign-in')} testID="pub-cm-open" />
        </Card>))}
      <P muted style={{ fontSize: 13 }}>{t.pubCmJoinNote}</P>
      {!me ? <Button small kind="line" title={t.sbJoin} onPress={() => Linking.openURL(`${WEB_URL}/join`)} testID="pub-cm-join" /> : null}
    <SponsoredSlot slot="communities" />
      </Screen>
  );
}
