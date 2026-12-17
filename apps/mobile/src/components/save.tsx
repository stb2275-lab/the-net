import React, { useEffect, useState } from 'react';
import { Button } from './ui';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';
import { errorText } from '../lib/errors';

// Save or unsave a member business, event, job, resource, exchange post or discussion to the member's private Saved list (POST /v1/ecosystem/saved, the same list as the website's /portal/saved).
// The current state is read from GET /v1/ecosystem/saved. A save made on this phone wins over a read that started before it, so a screen that
// re-renders while the save is on its way never shows the old state.
const known = new Map<string, { saved: boolean; at: number }>();
export function SaveButton({ kind, refId, testID, onError }: { kind: 'business' | 'event' | 'job' | 'resource' | 'exchange' | 'discussion' | 'course'; refId: string; testID?: string; onError?: (text: string) => void }) {
  const { t } = useI18n();
  const { me } = useSession();
  const key = `${kind}:${refId}`;
  const [saved, setSaved] = useState<boolean | null>(known.get(key)?.saved ?? null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!me) return;
    let live = true; const started = Date.now();
    api<{ items: { kind: string; refId: string }[] }>('/v1/ecosystem/saved').then(r => {
      const k = known.get(key);
      if (live && !(k && k.at >= started)) setSaved(r.items.some(i => i.kind === kind && i.refId === refId));
    }).catch(() => live && setSaved(s => s ?? false));
    return () => { live = false; };
  }, [me?.user.id, key]);
  if (!me || saved == null) return null;
  const toggle = async () => {
    setBusy(true);
    try { const r = await api<{ saved: boolean }>('/v1/ecosystem/saved', { body: { kind, refId, saved: !saved } }); known.set(key, { saved: r.saved, at: Date.now() }); setSaved(r.saved); }
    catch (e) { onError?.(errorText(e, t)); }
    finally { setBusy(false); }
  };
  return <Button small kind={saved ? 'dark' : 'line'} title={saved ? t.saved : t.save} busy={busy} onPress={toggle} testID={testID} />;
}
