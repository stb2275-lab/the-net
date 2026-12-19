import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { Card, H2, P, Field, Button, Notice } from './ui';
import { api, ApiError } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useLoad } from '../lib/useLoad';
import { errorText } from '../lib/errors';

// Website RR-218 (V30 0054): an owner or manager says by hand which member business a CRM contact belongs to
// (PUT /v1/crm/:biz/contacts/:id/member-link). THE NET never matches by name or email; a link THE NET made stays.
type C = { id: string; linkedBusinessId?: string | null; linkedUserId?: string | null; manualMemberLink?: boolean };
type Found = { id: string; name: string; city: string | null };

export function MemberLink({ biz, contact, canEdit, onChanged }: { biz: string; contact: C; canEdit: boolean; onChanged: () => void }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const path = `/v1/crm/${biz}/contacts/${contact.id}/member-link`;
  const linked = contact.linkedBusinessId ?? null;
  const b = useLoad(() => linked ? api<{ business: { id: string; name: string; slug: string } }>(`/v1/businesses/${linked}`).then(r => r.business).catch(() => null) : Promise.resolve(null), [linked]);
  const [q, setQ] = useState(''); const [found, setFound] = useState<Found[] | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const fail = (e: unknown) => setMsg({ tone: 'error', text: e instanceof ApiError && e.code && tx[`mlkErr_${e.code}`] ? tx[`mlkErr_${e.code}`]! : errorText(e, t) });
  const find = async () => {
    const term = q.trim().slice(0, 80); if (term.length < 2) return;
    setMsg(null);
    try { setFound((await api<{ businesses: Found[] }>(`/v1/businesses?q=${encodeURIComponent(term)}&limit=8`)).businesses.filter(x => x.id !== biz)); } catch (e) { fail(e); }
  };
  const put = async (memberBusinessId: string | null) => {
    setMsg(null); setBusy(true);
    try { await api(path, { method: 'PUT', body: { memberBusinessId } }); setMsg({ tone: 'ok', text: memberBusinessId ? t.mlkLinked : t.mlkRemoved }); setFound(null); setQ(''); onChanged(); }
    catch (e) { fail(e); } finally { setBusy(false); }
  };
  return (
    <Card testID="contact-member-link">
      <H2>{t.mlkTitle}</H2>
      {msg ? <Notice tone={msg.tone} testID="mlk-msg">{msg.text}</Notice> : null}
      {linked ? <>
        <P style={{ fontSize: 14 }} testID="mlk-with">
          {t.mlkWith.split('{b}')[0]}
          {b.data ? <Text accessibilityRole="link" style={{ textDecorationLine: 'underline' }} onPress={() => router.push(`/m/${b.data!.slug}`)} testID="mlk-business">{b.data.name}</Text> : t.mlkUnlisted}
          {`${t.mlkWith.split('{b}')[1] ?? ''} ${contact.manualMemberLink ? t.mlkByHand : t.mlkByNet}`}
        </P>
        {canEdit && contact.manualMemberLink && !contact.linkedUserId ? <Button small kind="line" busy={busy} title={t.mlkRemove} onPress={() => put(null)} testID="mlk-remove" /> : null}
      </> : <>
        <P muted style={{ fontSize: 13 }}>{t.mlkLine}</P>
        {canEdit ? <>
          <Field label={t.mlkFind} value={q} onChangeText={setQ} onSubmitEditing={find} maxLength={80} testID="mlk-q" />
          <Button small kind="line" title={t.mlkFindGo} disabled={q.trim().length < 2} onPress={find} testID="mlk-find" />
          {found && !found.length ? <P style={{ fontSize: 13 }} testID="mlk-none">{t.mlkNone}</P> : null}
          {found?.map(x => <View key={x.id} testID="member-link-option" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 }}>
            <P style={{ flex: 1, fontSize: 14 }}>{x.city ? `${x.name}, ${x.city}` : x.name}</P>
            <Button small kind="line" busy={busy} title={t.mlkLink} onPress={() => put(x.id)} testID="mlk-link" />
          </View>)}
        </> : null}
      </>}
    </Card>
  );
}
