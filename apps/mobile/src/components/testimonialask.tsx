import React, { useState } from 'react';
import { Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { P, H2, Card, Button, Notice, Row } from './ui';
import { api, ApiError } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';
import { day } from '../lib/format';

// Website RR-204: an owner, manager or sales rep asks a CRM contact for a testimonial with a one-time link to THE NET's own page. The link
// works for 30 days and is shown only once. The member sends it by their own email or text; THE NET sends nothing and reviews every
// testimonial before it shows on the member page.
type Req = { id: string; createdAt: string; expiresAt: string; via: string; status: string };

export function TestimonialAsk({ biz, contactId, name, archived }: { biz: string; contactId: string; name: string; archived: boolean }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const base = `/v1/crm/${biz}/contacts/${contactId}`;
  const list = useLoad(() => api<{ requests: Req[] }>(`${base}/testimonial-requests`).then(r => r.requests).catch(e => { if (e instanceof ApiError && e.status === 403) return null; throw e; }), [base]);
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  if (list.data === null || (!list.data && !list.error)) return null;
  const make = async () => {
    setBusy(true); setMsg(null);
    try { const r = await api<{ link: string }>(`${base}/testimonial-request`, { method: 'POST' }); setLink(r.link); list.reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  return (
    <Card testID="testimonial-request">
      <H2>{t.tqTitle}</H2>
      <P style={{ fontSize: 14 }}>{t.tqNote.replace('{name}', name)}</P>
      {link ? <Notice tone="ok" testID="testimonial-link">{`${t.tqSend.replace('{name}', name)} ${link}\n${t.tqOnce}`}</Notice> : null}
      {link ? <Row>
        <Button small kind="line" title={t.tqCopy} onPress={async () => { try { await Clipboard.setStringAsync(link); setMsg({ tone: 'ok', text: t.tqCopied }); } catch { setMsg({ tone: 'error', text: t.skCopyBlocked }); } }} testID="tq-copy" />
        <Button small kind="line" title={t.share} onPress={async () => { try { await Share.share({ message: link, url: link }); } catch { /* the member can copy the link instead */ } }} testID="tq-share" />
      </Row> : null}
      {msg ? <Notice tone={msg.tone} testID="tq-result">{msg.text}</Notice> : null}
      {!archived ? <Button small kind="line" title={t.tqMake} busy={busy} onPress={make} testID="tq-make" /> : null}
      {(list.data ?? []).map(x => <P key={x.id} testID="testimonial-request-row" style={{ fontSize: 13 }}>
        {`${t.tqAsked.replace('{date}', day(x.createdAt, locale))}${x.via === 'workflow' ? ` ${t.tqByWorkflow}` : ''} · `}<P style={{ fontSize: 13, fontWeight: '700' }} testID="tq-status">{tx[`tqSt_${x.status}`] ?? x.status}</P>
      </P>)}
    </Card>
  );
}
