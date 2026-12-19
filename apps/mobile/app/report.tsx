import React, { useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, H1, H2, P, Field, Button, Chip, Notice, Divider } from '../src/components/ui';
import { api } from '../src/lib/api';
import { useI18n } from '../src/lib/i18n';
import { useSession } from '../src/lib/session';
import { errorText } from '../src/lib/errors';
import type { Strings } from '../src/lib/strings';

// Same list as POST /v1/moderation/reports accepts.
const REASONS = ['spam', 'harassment', 'hate', 'violence', 'impersonation', 'fraud', 'phishing', 'unlawful_product', 'deceptive_financial', 'intellectual_property', 'privacy',
  'sexual_content', 'misinformation', 'other'] as const;
type Reason = typeof REASONS[number];
const TYPES = ['post', 'comment', 'business'] as const;

export default function ReportScreen() {
  const q = useLocalSearchParams<{ type: string; id: string; userId?: string; name?: string }>();
  const { t } = useI18n();
  const { me } = useSession();
  const type = (TYPES as readonly string[]).includes(q.type) ? q.type as typeof TYPES[number] : null;
  const [reason, setReason] = useState<Reason | null>(null);
  const [detail, setDetail] = useState('');
  const [sent, setSent] = useState(false);
  const [blockAsk, setBlockAsk] = useState(false);
  const [blockDone, setBlockDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const canBlock = !!q.userId && q.userId !== me?.user.id;

  const send = async () => {
    setErr(null); setBusy(true);
    try {
      await api('/v1/moderation/reports', { body: { targetType: type, targetId: q.id, reason, ...(detail.trim() ? { detail: detail.trim() } : {}) } });
      setSent(true);
    } catch (e) { setErr(errorText(e, t)); } finally { setBusy(false); }
  };
  const block = async () => {
    setErr(null); setBusy(true);
    try { await api('/v1/social/block', { body: { userId: q.userId, block: true } }); setBlockDone(true); setBlockAsk(false); }
    catch (e) { setErr(errorText(e, t)); } finally { setBusy(false); }
  };

  const label = type === 'comment' ? t.reportComment : type === 'business' ? t.reportBusiness : t.reportPost;
  return (
    <Screen testID="report" edges={['bottom']}>
      <H1>{t.reportTitle}</H1>
      {type && q.id ? <>
        <P muted>{label}{q.name ? ` · ${q.name}` : ''}</P>
        {sent ? <Notice tone="ok" testID="report-sent">{t.reportSent}</Notice> : <>
          <H2>{t.reportWhy}</H2>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {REASONS.map(r => <Chip key={r} testID={'reason-' + r} label={t[('rsn_' + r) as keyof Strings] as string} active={reason === r} onPress={() => setReason(r)} />)}
          </View>
          <Field label={t.reportDetail} value={detail} onChangeText={setDetail} multiline maxLength={3000} testID="report-detail" />
          <Button title={t.reportSend} disabled={!reason} busy={busy} onPress={send} testID="report-send" />
        </>}
        {canBlock ? <>
          <Divider />
          <H2>{t.blockMember}{q.name ? ` ${q.name}` : ''}</H2>
          {blockDone ? <Notice tone="ok" testID="block-done">{t.blocked}</Notice> : <>
            <P muted>{t.blockExplain}</P>
            {blockAsk ? <>
              <Button kind="danger" title={t.blockConfirm} busy={busy} onPress={block} testID="block-confirm" />
              <Button kind="line" title={t.cancel} onPress={() => setBlockAsk(false)} />
            </> : <Button kind="line" title={t.blockMember} onPress={() => setBlockAsk(true)} testID="block-start" />}
          </>}
        </> : null}
        {err ? <Notice tone="error">{err}</Notice> : null}
        {sent || blockDone ? <Button kind="dark" title={t.done} onPress={() => router.back()} testID="report-done" /> : null}
      </> : <Notice tone="error">{t.notFound}</Notice>}
    </Screen>
  );
}
