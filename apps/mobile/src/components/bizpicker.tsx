import React, { useState } from 'react';
import { Button, Field, ListItem, P } from './ui';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import type { Business } from '../lib/types';

export type Pick = { id: string; name: string } | null;

// Finds a member business by name in the directory (GET /v1/businesses?q=).
export function BizPicker({ label, value, onChange, exclude, testID }: { label: string; value: Pick; onChange: (p: Pick) => void; exclude: (string | undefined)[]; testID: string }) {
  const { t } = useI18n();
  const [q, setQ] = useState(''); const [found, setFound] = useState<Business[] | null>(null);
  const search = async () => setFound((await api<{ businesses: Business[] }>(`/v1/businesses?limit=8&q=${encodeURIComponent(q.trim())}`)).businesses.filter(b => !exclude.includes(b.id)));
  if (value) return <ListItem testID={`${testID}-picked`} title={`${label}: ${value.name}`} right={<P muted onPress={() => onChange(null)}>{t.inChange}</P>} />;
  return <>
    <Field label={label} value={q} onChangeText={setQ} onSubmitEditing={search} testID={`${testID}-search`} />
    <Button small kind="line" title={t.search} disabled={!q.trim()} onPress={search} testID={`${testID}-search-go`} />
    {found?.map(b => <ListItem key={b.id} testID={`${testID}-pick`} title={b.name} subtitle={b.city} onPress={() => { onChange({ id: b.id, name: b.name }); setFound(null); setQ(''); }} />)}
  </>;
}
