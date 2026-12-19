import React, { useState } from 'react';
import { router } from 'expo-router';
import { Screen, P, H2, Row, LoadState, Card, Button, Notice, Eyebrow } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { errorText } from '../../src/lib/errors';
import { withMember } from '../../src/components/membergate';

// Industry communities, the same as the website's /portal/communities (/v1/communities, website RR-97). Members join the ones that fit their
// business; administrators create and manage them on the website.
export type Community = { id: string; slug: string; name: string; description: string | null; status: string; members: number; joined: boolean; industries: { id: number; name: string }[] };

function Communities() {
  const { t } = useI18n();
  const { data, error, loading, reload } = useLoad(() => api<{ canManage: boolean; communities: Community[] }>('/v1/communities'), [], 'communities');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null); const [busy, setBusy] = useState<string | null>(null);
  const join = async (c: Community) => {
    setMsg(null); setBusy(c.id);
    try { await api(`/v1/communities/${c.id}/join`, { body: c.joined ? { leave: true } : {} }); setMsg({ tone: 'ok', text: c.joined ? t.cmLeft : t.cmJoined }); reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(null); }
  };
  return (
    <Screen testID="communities" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <P muted>{t.cmIntro}</P>
      {msg ? <Notice tone={msg.tone} testID="cm-msg">{msg.text}</Notice> : null}
      {(loading || error) && !data ? <LoadState loading={loading} error={error} onRetry={reload} hasData={false} />
        : data?.communities.length ? data.communities.map(c => (
          <Card key={c.id} testID="cm-card">
            {c.status === 'archived' || c.joined ? <Eyebrow>{[c.status === 'archived' ? t.cmArchived : null, c.joined ? t.cmMember : null].filter(Boolean).join(' · ')}</Eyebrow> : null}
            <H2>{c.name}</H2>
            {c.description ? <P muted>{c.description}</P> : null}
            <P style={{ fontSize: 13 }} testID="cm-meta">{`${t.cmIndustries}: ${c.industries.map(i => i.name).join(', ')} · ${c.members} ${c.members === 1 ? t.cmOneMember : t.cmMembers}`}</P>
            <Row style={{ marginTop: 6 }}>
              <Button small kind="line" title={t.cmOpen} onPress={() => router.push(`/business/community/${c.slug}`)} testID="cm-open" />
              {c.status === 'active' ? <Button small kind={c.joined ? 'line' : 'gold'} busy={busy === c.id} title={c.joined ? t.cmLeave : t.cmJoin} onPress={() => join(c)} testID="cm-join" /> : null}
            </Row>
          </Card>))
        : <P muted testID="cm-none">{t.cmNone}</P>}
      {data?.canManage ? <P muted style={{ fontSize: 13 }} testID="cm-manage-web">{t.cmManageWeb}</P> : null}
    </Screen>
  );
}

export default withMember(Communities, false);
