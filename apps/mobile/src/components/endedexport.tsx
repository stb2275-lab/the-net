import React, { useState } from 'react';
import { Card, H2, P, Button, Notice } from './ui';
import { api, authHeaders, url, ApiError } from '../lib/api';
import { errorText } from '../lib/errors';
import { saveBytes } from '../lib/files';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';

type E = { businessId: string; name: string; role: string; state: string; stateLabel: string };

// Website RR-131 (S25-0581): after a membership ends (suspended, canceled, expired, or the application was not approved), the owner or a
// manager downloads the business's records right away. Shows nothing for anyone else. Downloading changes nothing.
export function EndedExport() {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { data } = useLoad(() => api<{ businesses: E[] }>('/v1/privacy/ended-export').then(r => r.businesses).catch(() => [] as E[]), []);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  if (!data?.length) return null;
  const download = async (b: E) => {
    setMsg(null);
    try {
      const r = await fetch(url(`/v1/privacy/ended-export/${b.businessId}`), { headers: await authHeaders() });
      if (!r.ok) throw new ApiError(r.status, 'download_failed', '');
      await saveBytes(`thenet-business-data-${b.businessId.slice(0, 8)}.json`, new Uint8Array(await r.arrayBuffer()), 'application/json');
      setMsg({ tone: 'ok', text: t.eeSaved });
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  return (
    <Card testID="ended-export">
      <H2>{t.eeTitle}</H2>
      <P muted style={{ fontSize: 13 }}>{t.eeNote}</P>
      {data.map(b => <Card key={b.businessId} testID="ended-export-row">
        <P style={{ fontWeight: '700' }}>{b.name}</P>
        <P muted style={{ fontSize: 13 }}>{tx[`eeSt_${b.state}`] ?? b.stateLabel}</P>
        <Button small kind="line" title={t.eeTitle} onPress={() => download(b)} testID="ended-export-download" />
      </Card>)}
      {msg ? <Notice tone={msg.tone} testID="ended-export-msg">{msg.text}</Notice> : null}
    </Card>
  );
}
