import React, { useCallback, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { Screen, H2, P, ListItem, LoadState } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { listDrafts, type LocalDraft } from '../../src/lib/drafts';
import { day } from '../../src/lib/format';
import { withMember } from '../../src/components/membergate';

type SD = { id: string; kind: string; body: string; createdAt: string };

// Drafts saved on the server (started here or on the website) and drafts kept only on this phone.
function Drafts() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const [local, setLocal] = useState<LocalDraft[]>([]);
  useFocusEffect(useCallback(() => { listDrafts().then(setLocal); }, []));
  const month = new Date().toISOString().slice(0, 7);
  const { data, error, loading, reload } = useLoad(() => business ? api<{ drafts: SD[] }>(`/v1/ecosystem/publishing?businessId=${business.id}&month=${month}`).then(r => r.drafts) : Promise.resolve([] as SD[]), [business?.id]);
  return (
    <Screen testID="drafts" refreshing={loading} onRefresh={() => { reload(); listDrafts().then(setLocal); }} edges={['bottom']}>
      <H2>{t.serverDrafts}</H2>
      <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
      {data && !data.length ? <P muted>{t.noDrafts}</P> : null}
      {data?.map(x => <ListItem key={x.id} testID="server-draft" title={x.body.slice(0, 80) || x.kind} subtitle={day(x.createdAt, locale)} onPress={() => router.push({ pathname: '/compose', params: { serverId: x.id } })} />)}
      <H2>{t.deviceDrafts}</H2>
      {local.length ? local.map(x => <ListItem key={x.id} testID="device-draft" title={x.body.slice(0, 80) || x.kind} subtitle={day(x.updatedAt, locale)} onPress={() => router.push({ pathname: '/compose', params: { draft: x.id } })} />) : <P muted>{t.noDrafts}</P>}
    </Screen>
  );
}

export default withMember(Drafts, false);
