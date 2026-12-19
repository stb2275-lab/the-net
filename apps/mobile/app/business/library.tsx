import React, { useState } from 'react';
import { Linking } from 'react-native';
import { Screen, P, H2, Chip, Row, LoadState, Card, Button, Field, Notice, Eyebrow } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { withMember } from '../../src/components/membergate';

type Item = { id: string; kind: 'clip' | 'photo' | 'story' | 'quote' | 'graphic'; title: string; url: string; caption: string | null; approved: boolean; public: boolean;
  takenDown: { at: string; reason: string } | null; withdrawn: { at: string; reason: string | null } | null; business: { id: string; name: string } };
const KINDS = ['clip', 'photo', 'story', 'quote', 'graphic'] as const;

// The business's Content Library, the same as the website's /portal/library (/v1/spotlight/library).
function Library() {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { business } = useSession();
  const biz = business!.id;
  const [more, setMore] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [f, setF] = useState({ title: '', kind: 'clip' as (typeof KINDS)[number], url: '', caption: '' });
  const [busy, setBusy] = useState<string | null>(null);
  const { data, error, loading, offline, reload } = useLoad(() => api<{ items: Item[] }>(`/v1/spotlight/library?businessId=${biz}`).then(r => r.items), [biz], `library-${biz}`);
  const act = (key: string, path: string, body: Record<string, unknown>) => async () => {
    setMsg(null); setBusy(key);
    try { await api(path, { body }); setMsg({ tone: 'ok', text: t.lbSaved }); reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
    finally { setBusy(null); }
  };
  const add = async () => {
    setMsg(null);
    if (!/^https:\/\//.test(f.url.trim())) { setMsg({ tone: 'error', text: t.lbHttps }); return; }
    await act('add', '/v1/spotlight/library', { businessId: biz, kind: f.kind, title: f.title.trim(), url: f.url.trim(), ...(f.caption.trim() ? { caption: f.caption.trim() } : {}) })();
    setF(x => ({ ...x, title: '', url: '', caption: '' }));
  };
  return (
    <Screen testID="library" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <P muted style={{ fontSize: 13 }}>{t.lbNote}</P>
      <P accessibilityRole="button" style={{ fontSize: 13, textDecorationLine: 'underline', marginBottom: 6 }} onPress={() => setMore(!more)} testID="library-more">{more ? t.piLess : t.piMore}</P>
      {more ? <P muted style={{ fontSize: 13 }} testID="library-more-text">{t.lbMoreDetail}</P> : null}
      {msg ? <Notice tone={msg.tone} testID="library-msg">{msg.text}</Notice> : null}
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data ? data.length ? data.map(i => {
        const status = i.withdrawn ? t.lbWithdrawn : i.kind === 'clip' ? (i.takenDown ? t.lbTakenDown : i.public ? t.lbInGallery : null) : !i.approved ? t.lbWaiting : null;
        return <Card key={i.id} testID="library-item" label={i.title}>
          <Eyebrow>{[tx[`lbKind_${i.kind}`] ?? i.kind, status].filter(Boolean).join(' · ')}</Eyebrow>
          <P style={{ fontWeight: '700' }}>{i.title}</P>
          {i.caption ? <P style={{ fontSize: 14 }}>{i.caption}</P> : null}
          {i.takenDown ? <P style={{ fontSize: 13 }} testID="library-taken-down">{`${t.lbTakenBy} ${i.takenDown.reason}`}</P> : null}
          <Row>
            <Button small kind="line" title={t.lbOpen} onPress={() => Linking.openURL(i.url)} testID="library-open" />
            {!i.approved && i.kind !== 'clip' && i.business.id === biz ? <Button small title={t.lbApprove} busy={busy === i.id} onPress={act(i.id, `/v1/spotlight/library/${i.id}/approve`, { approve: true })} testID="library-approve" /> : null}
            {i.kind === 'clip' && !i.takenDown && !i.withdrawn && i.business.id === biz ? <Button small kind="line" title={i.public ? t.lbHide : t.lbShow} busy={busy === i.id}
              onPress={act(i.id, `/v1/spotlight/library/${i.id}/public`, { show: !i.public })} testID="library-gallery" /> : null}
          </Row>
        </Card>;
      }) : <P muted testID="library-none">{t.lbNone}</P> : null}
      <Card testID="library-form">
        <H2>{t.lbAdd}</H2>
        <Field label={t.lbTitleField} value={f.title} onChangeText={v => setF({ ...f, title: v })} maxLength={160} testID="library-title" />
        <P muted style={{ fontSize: 13 }}>{t.lbType}</P>
        <Row style={{ marginBottom: 8 }}>{KINDS.map(k => <Chip key={k} label={tx[`lbKind_${k}`]!} active={f.kind === k} onPress={() => setF({ ...f, kind: k })} testID={`library-kind-${k}`} />)}</Row>
        <Field label={t.lbUrl} value={f.url} onChangeText={v => setF({ ...f, url: v })} autoCapitalize="none" autoCorrect={false} keyboardType="url" maxLength={500} testID="library-url" />
        <Field label={t.lbCaption} value={f.caption} onChangeText={v => setF({ ...f, caption: v })} maxLength={1000} testID="library-caption" />
        <Button title={t.lbAddBtn} busy={busy === 'add'} disabled={f.title.trim().length < 3 || !f.url.trim()} onPress={add} testID="library-add" />
      </Card>
    </Screen>
  );
}

export default withMember(Library, true);
