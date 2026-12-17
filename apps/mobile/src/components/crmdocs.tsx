import React, { useState } from 'react';
import { P, H2, Card, Field, Button, Notice, Row } from './ui';
import { api, authHeaders, url, ApiError } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';
import { day } from '../lib/format';
import { pickDocument, saveBytes } from '../lib/files';

type Doc = { id: string; title: string; filename: string; contentType: string; sizeBytes: number; createdAt: string; uploadedByName: string | null };

/** Documents kept with one CRM contact (website RR-79, /v1/crm/:biz/documents): list, open, add from the phone, remove. Private to the business. */
export function ContactDocuments({ biz, contactId, onChange }: { biz: string; contactId: string; onChange?: () => void }) {
  const { t, locale } = useI18n();
  const base = `/v1/crm/${biz}/documents`;
  const docs = useLoad(() => api<{ documents: Doc[] }>(`${base}?contactId=${contactId}`).then(r => r.documents), [biz, contactId]);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const add = async () => {
    setMsg(null);
    const f = await pickDocument().catch(() => null);
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) { setMsg({ tone: 'error', text: t.docTooBig }); return; }
    setBusy('add');
    try {
      await api(base, { body: { contactId, filename: f.name, base64: f.base64, ...(title.trim() ? { title: title.trim() } : {}) } });
      setTitle(''); setMsg({ tone: 'ok', text: t.docAdded }); docs.reload(); onChange?.();
    } catch (e) { setMsg({ tone: 'error', text: e instanceof ApiError && e.code === 'file_size' ? t.docTooBig : errorText(e, t) }); }
    finally { setBusy(null); }
  };
  const open = async (d: Doc) => {
    setMsg(null); setBusy(d.id);
    try {
      const r = await fetch(url(`${base}/${d.id}/file`), { headers: await authHeaders() });
      if (!r.ok) throw new ApiError(r.status, 'download_failed', '');
      await saveBytes(d.filename, new Uint8Array(await r.arrayBuffer()), d.contentType);
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
    finally { setBusy(null); }
  };
  const remove = async (d: Doc) => {
    setMsg(null); setBusy(d.id);
    try { await api(`${base}/${d.id}`, { method: 'DELETE' }); setMsg({ tone: 'ok', text: t.docRemoved }); docs.reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
    finally { setBusy(null); }
  };
  return (
    <>
      <H2>{t.docTitle}</H2>
      {msg ? <Notice tone={msg.tone} testID="doc-msg">{msg.text}</Notice> : null}
      {docs.data?.length ? docs.data.map(d => <Card key={d.id} testID="contact-document" label={d.title}>
        <P style={{ fontWeight: '700' }}>{d.title}</P>
        <P muted style={{ fontSize: 13 }}>{[d.filename, `${Math.max(1, Math.round(d.sizeBytes / 1024))} ${t.docKb}`, day(d.createdAt, locale), d.uploadedByName].filter(Boolean).join(' · ')}</P>
        <Row>
          <Button small kind="line" title={t.docOpen} busy={busy === d.id} onPress={() => open(d)} testID="doc-open" />
          <Button small kind="line" title={t.docRemove} onPress={() => remove(d)} testID="doc-remove" />
        </Row>
      </Card>) : docs.data ? <P muted testID="doc-none">{t.docNone}</P> : null}
      {docs.error ? <Notice tone="error">{errorText(docs.error, t)}</Notice> : null}
      <Card testID="doc-form">
        <P muted style={{ fontSize: 13 }}>{t.docRules}</P>
        <Field label={t.docTitleField} value={title} onChangeText={setTitle} maxLength={200} testID="doc-title" />
        <Button kind="dark" title={t.docChoose} busy={busy === 'add'} onPress={add} testID="doc-add" />
      </Card>
    </>
  );
}
