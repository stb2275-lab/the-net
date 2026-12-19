import React, { useState } from 'react';
import { Screen, P, H2, Chip, Row, LoadState, Card, Button, Field, Notice } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { dateTime, day } from '../../src/lib/format';
import { saveJson } from '../../src/lib/saveJson';
import { withMember } from '../../src/components/membergate';

type Req = { id: string; kind: 'export' | 'correct' | 'opt_out_sale_share'; status: string; dueAt: string | null; createdAt: string; completedAt: string | null; resolution: string | null;
  verifiedAt: string | null; exportAvailable: boolean; exportExpiresAt: string | null };
const KINDS = ['export', 'correct', 'opt_out_sale_share'] as const;

// Privacy requests, the same records as the website's Settings, Account, Privacy requests (website RR-63, /v1/privacy). A member files a request for a copy
// of their data, a correction or an opt-out of sale or sharing, confirms it with their password, and downloads the copy for 72 hours once member support has
// prepared it. Owners and managers also turn matchmaking suggestions of their business off or on. Deletion keeps its own flow in Settings.
function Privacy() {
  const { t, locale } = useI18n();
  const { me } = useSession();
  const tx = t as unknown as Record<string, string>;
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [kind, setKind] = useState<(typeof KINDS)[number]>('export');
  const [corrName, setCorrName] = useState(''); const [corrHeadline, setCorrHeadline] = useState(''); const [detail, setDetail] = useState('');
  const [pw, setPw] = useState<Record<string, string>>({});
  const bizs = me?.businesses ?? [];
  const { data, error, loading, offline, reload } = useLoad(async () => {
    const [r, d] = await Promise.all([api<{ requests: Req[] }>('/v1/privacy/requests'),
      Promise.all(bizs.map(async b => ({ b, enabled: await api<{ enabled: boolean }>(`/v1/privacy/match-discovery?businessId=${b.id}`).then(x => x.enabled).catch(() => null) })))]);
    return { requests: r.requests, discovery: d };
  }, [me?.user.id], `privacy-${me?.user.id}`);
  const run = (f: () => Promise<unknown>, ok: string) => async () => { setMsg(null); try { await f(); setMsg({ tone: 'ok', text: ok }); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } };
  const file = run(async () => {
    await api('/v1/privacy/requests', { body: { kind, ...(detail.trim() ? { detail: detail.trim() } : {}),
      ...(kind === 'correct' && corrName.trim() ? { correctionName: corrName.trim() } : {}), ...(kind === 'correct' && corrHeadline.trim() ? { correctionHeadline: corrHeadline.trim() } : {}) } });
    setDetail(''); setCorrName(''); setCorrHeadline('');
  }, t.prFiledOk);
  const download = (q: Req) => run(async () => {
    const copy = await api<unknown>(`/v1/privacy/requests/${q.id}/export`);
    await saveJson(`thenet-account-data-${q.id.slice(0, 8)}.json`, copy);
  }, t.prDownloaded);
  const canFile = kind !== 'correct' || !!corrName.trim() || !!corrHeadline.trim();
  return (
    <Screen testID="privacy" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <P muted style={{ fontSize: 13 }}>{t.prNote}</P>
      {msg ? <Notice tone={msg.tone} testID="privacy-msg">{msg.text}</Notice> : null}
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data && !data.requests.length ? <P muted testID="privacy-none">{t.prNone}</P> : null}
      {data?.requests.map(q => <Card key={q.id} testID="privacy-row">
        <P style={{ fontWeight: '700' }}>{tx[`prKind_${q.kind}`] ?? q.kind}</P>
        <P muted style={{ fontSize: 13 }} testID="privacy-status">{`${tx[`prStatus_${q.status}`] ?? q.status} · ${t.prFiled} ${dateTime(q.createdAt, locale)}${q.dueAt ? ` · ${t.prDue} ${day(q.dueAt, locale)}` : ''}${q.verifiedAt ? ` · ${t.prConfirmedTag}` : ''}${q.completedAt ? ` · ${t.prClosed} ${day(q.completedAt, locale)}` : ''}`}</P>
        {q.resolution ? <P style={{ fontSize: 14 }} testID="privacy-resolution">{q.resolution}</P> : null}
        {q.exportAvailable && q.exportExpiresAt ? <>
          <Button small title={t.prDownload} onPress={download(q)} testID="privacy-download" />
          <P muted style={{ fontSize: 13 }}>{`${t.prAvailableUntil} ${dateTime(q.exportExpiresAt, locale)}`}</P>
        </> : null}
        {!q.verifiedAt && !['completed', 'denied'].includes(q.status) ? <>
          <Field label={t.prPassword} value={pw[q.id] ?? ''} onChangeText={v => setPw(p => ({ ...p, [q.id]: v }))} secureTextEntry autoComplete="current-password" testID="privacy-password" />
          <Button small kind="line" title={t.prConfirm} disabled={!pw[q.id]} onPress={run(async () => { await api(`/v1/privacy/requests/${q.id}/verify`, { body: { password: pw[q.id] } }); setPw(p => ({ ...p, [q.id]: '' })); }, t.prConfirmed)} testID="privacy-confirm" />
        </> : null}
      </Card>)}
      <Card testID="privacy-form">
        <H2>{t.prNew}</H2>
        <Row style={{ marginBottom: 8 }}>{KINDS.map(k => <Chip key={k} label={tx[`prKind_${k}`]!} active={kind === k} onPress={() => setKind(k)} testID={`privacy-kind-${k}`} />)}</Row>
        {kind === 'correct' ? <>
          <Field label={t.prCorrName} value={corrName} onChangeText={setCorrName} maxLength={120} testID="privacy-corr-name" />
          <Field label={t.prCorrHeadline} value={corrHeadline} onChangeText={setCorrHeadline} maxLength={200} testID="privacy-corr-headline" />
        </> : null}
        <Field label={t.prDetail} value={detail} onChangeText={setDetail} multiline maxLength={2000} testID="privacy-detail" />
        <Button title={t.prFile} disabled={!canFile} onPress={file} testID="privacy-file" />
      </Card>
      {data?.discovery.length ? <Card testID="match-discovery">
        <H2>{t.prMatchTitle}</H2>
        <P muted style={{ fontSize: 13 }}>{t.prMatchNote}</P>
        {data.discovery.map(({ b, enabled }) => <Card key={b.id} testID="match-discovery-row">
          <P style={{ fontWeight: '700' }}>{b.name}</P>
          {enabled == null ? null : <>
            <P muted style={{ fontSize: 13 }} testID="match-discovery-state">{enabled ? t.prMatchOn : t.prMatchOff}</P>
            {b.role === 'owner' || b.role === 'manager' ? <Button small kind="line" title={enabled ? t.prMatchStop : t.prMatchStart}
              onPress={run(() => api('/v1/privacy/match-discovery', { method: 'PUT', body: { businessId: b.id, enabled: !enabled } }), enabled ? t.prMatchOff : t.prMatchOn)} testID="match-discovery-toggle" /> : null}
          </>}
        </Card>)}
      </Card> : null}
    </Screen>
  );
}

export default withMember(Privacy, false);
