import React, { useState } from 'react';
import { router } from 'expo-router';
import { Screen, P, H2, Row, LoadState, Card, Button, Notice, Field } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { PageIntro } from '../../src/components/pageintro';
import { MembersLine } from '../../src/components/membersline';
import type { Business } from '../../src/lib/types';
import { withMember } from '../../src/components/membergate';

// Member Database, the same as the website's /portal/database (RR-168): members to support this month, each with
// View page and share (/m/slug) and Message. Making a Spotlight of the Month stays with the office on the website.
function Database() {
  const { t } = useI18n();
  const { business } = useSession();
  const [text, setText] = useState(''); const [query, setQuery] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const { data, error, loading, reload } = useLoad(() => api<{ businesses: Business[] }>(`/v1/businesses?limit=50${query ? `&q=${encodeURIComponent(query.slice(0, 120))}` : ''}`), [query], `database-${query}`);
  const message = async (b: Business) => {
    setErr(null);
    try { const c = await api<{ id: string }>('/v1/network/message-business', { body: { businessId: b.id } }); router.push({ pathname: '/conversation/[id]', params: { id: c.id, title: b.name } }); }
    catch (e) { setErr(errorText(e, t)); }
  };
  return (
    <Screen testID="database" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <PageIntro k="database" />
      <MembersLine />
      <Field label={t.dbSearch} value={text} onChangeText={setText} onSubmitEditing={() => setQuery(text.trim())} returnKeyType="search" testID="db-q" />
      <Button small kind="line" title={t.mbSearchBtn} onPress={() => setQuery(text.trim())} testID="db-search" />
      {err ? <Notice tone="error" testID="db-msg">{err}</Notice> : null}
      <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
      {data ? (data.businesses.length ? data.businesses.map(b => (
        <Card key={b.id} testID="db-card">
          <H2>{b.name}</H2>
          {b.city || b.region ? <P muted style={{ fontSize: 13 }}>{[b.city, b.region].filter(Boolean).join(', ')}</P> : null}
          <Row style={{ marginTop: 6 }}>
            <Button small title={t.dbView} onPress={() => router.push(`/m/${b.slug}`)} testID="db-view" />
            {b.id !== business?.id ? <Button small kind="line" title={t.mbMessage} onPress={() => message(b)} testID="db-message" /> : null}
          </Row>
        </Card>
      )) : <P muted testID="db-none">{t.dbNone}</P>) : null}
      <Notice tone="info" testID="your-three">{t.dbThree}</Notice>
    </Screen>
  );
}

export default withMember(Database, false);
