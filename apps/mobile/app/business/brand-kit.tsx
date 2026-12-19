import React, { useState } from 'react';
import { View } from 'react-native';
import { Screen, H2, P, Card, Field, Button, Notice, Row, LoadState } from '../../src/components/ui';
import { api, authHeaders, url, ApiError } from '../../src/lib/api';
import { errorText } from '../../src/lib/errors';
import { pickDocument, saveBytes } from '../../src/lib/files';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { day } from '../../src/lib/format';
import { withMember } from '../../src/components/membergate';

type Color = { label: string; hex: string };
type File = { id: string; title: string; filename: string; contentType: string; sizeBytes: number; uploadedBy: string | null; createdAt: string };
type Kit = { canEdit: boolean; tagline: string; colors: Color[]; fonts: string; voice: string; usageNotes: string; updatedAt: string | null; files: File[]; maxFiles: number; maxBytes: number };
const KIND: Record<string, string> = { 'image/png': 'PNG', 'image/jpeg': 'JPEG', 'image/gif': 'GIF', 'image/webp': 'WebP', 'image/svg+xml': 'SVG', 'application/pdf': 'PDF', 'application/zip': 'ZIP' };
const EXT = /\.(png|jpe?g|gif|webp|svg|pdf|zip)$/i;
const HEX = /^#?[0-9a-fA-F]{6}$/;
class LocalProblem extends Error {}

// Website RR-135 (C21-0160): one private brand kit per member business, the same as /portal/brand-kit. People in the business see it;
// the owner and managers change it. Files are checked by the API (type, signature, 5 MB, SHA-256 checked again on download).
function BrandKit() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const biz = business?.id;
  const base = `/v1/brand-kit/${biz}`;
  const kit = useLoad(() => biz ? api<Kit>(base) : Promise.resolve(null), [biz]);
  const [form, setForm] = useState<{ tagline: string; colors: Color[]; fonts: string; voice: string; usageNotes: string } | null>(null);
  const [title, setTitle] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const k = kit.data;
  const size = (n: number) => n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setMsg(null); setBusy(key);
    try { await fn(); setMsg({ tone: 'ok', text: ok }); kit.reload(); }
    catch (e) { setMsg({ tone: 'error', text: e instanceof LocalProblem ? e.message : e instanceof ApiError && e.code === 'file_size' ? t.bkTooBig : errorText(e, t) }); }
    finally { setBusy(null); }
  };
  if (!biz) return <Screen testID="brand-kit"><Notice testID="brand-kit-none">{t.bkNeedBusiness}</Notice></Screen>;
  const f = form ?? (k ? { tagline: k.tagline, colors: Array.from({ length: 8 }, (_, i) => k.colors[i] ?? { label: '', hex: '' }), fonts: k.fonts, voice: k.voice, usageNotes: k.usageNotes } : null);
  const setColor = (i: number, c: Partial<Color>) => f && setForm({ ...f, colors: f.colors.map((x, j) => j === i ? { ...x, ...c } : x) });
  const save = () => run('save', async () => {
    const colors = f!.colors.filter(c => c.hex.trim());
    if (colors.some(c => !HEX.test(c.hex.trim()))) throw new LocalProblem(t.bkHexInvalid);
    await api(base, { method: 'PUT', body: { tagline: f!.tagline, colors: colors.map(c => ({ label: c.label, hex: c.hex.trim() })), fonts: f!.fonts, voice: f!.voice, usageNotes: f!.usageNotes } });
    setForm(null);
  }, t.bkSaved);
  const add = async () => {
    setMsg(null);
    const p = await pickDocument().catch(() => null);
    if (!p) return;
    if (!EXT.test(p.name)) { setMsg({ tone: 'error', text: t.bkType }); return; }
    if (p.size > 5 * 1024 * 1024) { setMsg({ tone: 'error', text: t.bkTooBig }); return; }
    await run('add', () => api(`${base}/files`, { body: { filename: p.name, base64: p.base64, ...(title.trim() ? { title: title.trim() } : {}) } }).then(() => setTitle('')), t.bkAdded);
  };
  const download = (d: File) => run(d.id, async () => {
    const r = await fetch(url(`${base}/files/${d.id}`), { headers: await authHeaders() });
    if (!r.ok) throw new ApiError(r.status, 'download_failed', '');
    await saveBytes(d.filename, new Uint8Array(await r.arrayBuffer()), d.contentType);
  }, t.bkDownloaded);
  const remove = (d: File) => run('del' + d.id, () => api(`${base}/files/${d.id}`, { method: 'DELETE' }).then(() => setConfirm(null)), t.bkDeleted);
  return (
    <Screen testID="brand-kit" refreshing={kit.loading} onRefresh={kit.reload} edges={['bottom']}>
      <P muted>{t.bkNote}</P>
      <LoadState loading={kit.loading} error={kit.error} onRetry={kit.reload} hasData={!!k} />
      {msg ? <Notice tone={msg.tone} testID="brand-msg">{msg.text}</Notice> : null}
      {k ? <>
        <Card testID="brand-kit-view">
          <H2>{business!.name}</H2>
          {k.tagline ? <P style={{ fontWeight: '700' }} testID="brand-tagline">{k.tagline}</P> : null}
          {k.colors.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>{k.colors.map((c, i) => <View key={i} testID="brand-color" style={{ alignItems: 'center' }}>
            <View accessibilityLabel={`${c.label} ${c.hex}`} accessibilityRole="image" style={{ width: 56, height: 56, borderRadius: 8, backgroundColor: c.hex, borderWidth: 1, borderColor: '#cccccc' }} />
            <P style={{ fontSize: 13, marginBottom: 0 }}>{c.label}</P><P muted style={{ fontSize: 13 }}>{c.hex}</P></View>)}</View>
            : <P muted testID="brand-no-colors">{t.bkNoColors}</P>}
          {k.fonts ? <P testID="brand-fonts">{`${t.bkFonts}: ${k.fonts}`}</P> : null}
          {k.voice ? <P testID="brand-voice">{`${t.bkVoice}: ${k.voice}`}</P> : null}
          {k.usageNotes ? <P testID="brand-usage">{`${t.bkUsage}: ${k.usageNotes}`}</P> : null}
          {k.updatedAt ? <P muted style={{ fontSize: 13 }}>{t.bkChanged.replace('{date}', day(k.updatedAt, locale))}</P> : null}
        </Card>

        <View testID="brand-files-title"><H2>{t.bkFiles.replace('{n}', String(k.files.length)).replace('{m}', String(k.maxFiles))}</H2></View>
        {k.files.length ? k.files.map(d => <Card key={d.id} testID="brand-file" label={d.title}>
          <P style={{ fontWeight: '700' }}>{d.title}</P>
          <P muted style={{ fontSize: 13 }}>{[`${KIND[d.contentType] ?? d.contentType}, ${size(d.sizeBytes)}`, `${t.bkAdded1} ${day(d.createdAt, locale)}`, d.uploadedBy].filter(Boolean).join(' · ')}</P>
          {confirm === d.id ? <Notice tone="error" testID="brand-delete-confirm">{t.bkDeleteQ.replace('{title}', d.title)}</Notice> : null}
          <Row>
            <Button small kind="line" title={t.bkDownload} busy={busy === d.id} onPress={() => download(d)} testID="brand-file-download" />
            {k.canEdit ? confirm === d.id ? <>
              <Button small kind="danger" title={t.bkDeleteYes} busy={busy === 'del' + d.id} onPress={() => remove(d)} testID="brand-file-delete-yes" />
              <Button small kind="line" title={t.bkKeep} onPress={() => setConfirm(null)} testID="brand-file-keep" />
            </> : <Button small kind="line" title={t.bkDelete} onPress={() => setConfirm(d.id)} testID="brand-file-delete" /> : null}
          </Row>
        </Card>) : <P muted testID="brand-no-files">{t.bkNoFiles}</P>}
        {k.canEdit ? k.files.length < k.maxFiles ? <Card testID="brand-file-form">
          <Field label={t.bkFileTitle} value={title} onChangeText={setTitle} maxLength={200} testID="brand-file-title" />
          <Button kind="dark" title={t.bkAdd} busy={busy === 'add'} onPress={add} testID="brand-file-add" />
          <P muted style={{ fontSize: 13 }}>{t.bkRules}</P>
        </Card> : <P muted testID="brand-files-full">{t.bkFull.replace('{m}', String(k.maxFiles))}</P> : null}

        {k.canEdit && f ? <Card testID="brand-kit-form">
          <H2>{t.bkEdit}</H2>
          <Field label={t.bkTagline} value={f.tagline} onChangeText={v => setForm({ ...f, tagline: v })} maxLength={160} testID="brand-tagline-input" />
          <P muted style={{ fontSize: 13 }}>{t.bkColorsNote}</P>
          {f.colors.map((c, i) => <View key={i} style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}><Field label={t.bkColorName.replace('{n}', String(i + 1))} value={c.label} onChangeText={v => setColor(i, { label: v })} maxLength={40} testID={`brand-color-label-${i}`} /></View>
            <View style={{ flex: 1 }}><Field label={t.bkColorCode.replace('{n}', String(i + 1))} value={c.hex} onChangeText={v => setColor(i, { hex: v })} maxLength={7} placeholder="#RRGGBB" autoCapitalize="characters" testID={`brand-color-hex-${i}`} /></View>
          </View>)}
          <Field label={t.bkFonts} value={f.fonts} onChangeText={v => setForm({ ...f, fonts: v })} maxLength={200} testID="brand-fonts-input" />
          <Field label={t.bkVoice} value={f.voice} onChangeText={v => setForm({ ...f, voice: v })} maxLength={1000} multiline testID="brand-voice-input" />
          <Field label={t.bkUsage} value={f.usageNotes} onChangeText={v => setForm({ ...f, usageNotes: v })} maxLength={1000} multiline testID="brand-usage-input" />
          <Button title={t.bkSave} busy={busy === 'save'} disabled={!form} onPress={save} testID="brand-save" />
        </Card> : !k.canEdit ? <P muted testID="brand-readonly">{t.bkReadOnly}</P> : null}
      </> : null}
    </Screen>
  );
}

export default withMember(BrandKit, true);
