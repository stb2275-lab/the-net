import React, { useEffect, useRef, useState } from 'react';
import { Image, ScrollView, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Screen, Field, Button, Chip, Row, Notice, P, Eyebrow } from '../src/components/ui';
import { api, ApiError } from '../src/lib/api';
import { useI18n } from '../src/lib/i18n';
import { useSession } from '../src/lib/session';
import { errorText } from '../src/lib/errors';
import { getDraft, saveDraft, deleteDraft, newDraftId, type LocalDraft, type LocalMedia } from '../src/lib/drafts';
import { uploadMedia } from '../src/lib/upload';
import { color } from '../src/theme';

const KINDS = ['text', 'announcement', 'opportunity', 'collaboration', 'success_story', 'education', 'promotion', 'question'] as const;

// Create Post. Text is saved to the phone as it is typed (offline draft saving). "Save draft" stores it on the server,
// so the member can continue on the website, and drafts started on the website open here from My Business > Drafts.
export default function Compose() {
  const params = useLocalSearchParams<{ draft?: string; serverId?: string; kind?: string }>();
  const { t } = useI18n();
  const { me, business } = useSession();
  const [d, setD] = useState<LocalDraft>({ id: params.draft ?? newDraftId(), kind: params.kind === 'question' ? 'question' : 'text', body: '', visibility: 'members', businessId: business?.id ?? null, media: [], serverPostId: params.serverId, updatedAt: '' });
  const [busy, setBusy] = useState<'publish' | 'draft' | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const loaded = useRef(false);
  const kindLabel: Record<string, string> = { text: t.kindText, announcement: t.kindAnnouncement, opportunity: t.kindOpportunity, collaboration: t.kindCollaboration, success_story: t.kindSuccess, education: t.kindEducation, promotion: t.kindPromotion, question: t.kindQuestion, photo: t.kindPhoto, video: t.kindVideo };

  useEffect(() => {
    (async () => {
      if (params.draft) { const x = await getDraft(params.draft); if (x) setD(x); }
      else if (params.serverId) {
        try { const r = await api<{ post: { id: string; kind: string; body: string; visibility: 'public' | 'members'; business: { id: string } | null } }>(`/v1/social/posts/${params.serverId}`);
          setD(x => ({ ...x, kind: r.post.kind, body: r.post.body, visibility: r.post.visibility, businessId: r.post.business?.id ?? null, serverPostId: r.post.id })); }
        catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
      }
      loaded.current = true;
    })();
  }, [params.draft, params.serverId]);

  // Keep the draft on the phone as the member types, so a closed app or lost signal never loses it.
  useEffect(() => {
    if (!loaded.current || (!d.body.trim() && !d.media.length)) return;
    const h = setTimeout(() => saveDraft(d), 600);
    return () => clearTimeout(h);
  }, [d]);

  const pick = async (camera: boolean, video: boolean) => {
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: video ? ['videos'] : ['images'], quality: 0.8, videoMaxDuration: 300, videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium };
    if (camera) { const p = await ImagePicker.requestCameraPermissionsAsync(); if (!p.granted) { setMsg({ tone: 'error', text: t.cameraDenied }); return; } }
    const r = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync({ ...opts, allowsMultipleSelection: !video, selectionLimit: 10 });
    if (r.canceled) return;
    const add: LocalMedia[] = r.assets.map(a => ({ uri: a.uri, mimeType: a.mimeType ?? (video ? 'video/mp4' : 'image/jpeg'), bytes: a.fileSize ?? 0, name: a.fileName ?? (video ? 'video.mp4' : 'photo.jpg'), state: 'pending' }));
    setD(x => ({ ...x, kind: x.kind === 'text' ? (video ? 'video' : 'photo') : x.kind, media: [...x.media, ...add].slice(0, 10) }));
  };

  const uploadAll = async (): Promise<string[] | null> => {
    const ids: string[] = [];
    for (const m of d.media) {
      if (m.state === 'done' && m.assetId) { ids.push(m.assetId); continue; }
      m.state = 'uploading'; setD(x => ({ ...x }));
      try { ids.push(await uploadMedia(m, d.businessId, d.visibility)); m.state = 'done'; }
      catch (e) {
        m.state = 'failed'; setD(x => ({ ...x })); await saveDraft(d);
        setMsg({ tone: 'error', text: e instanceof ApiError && e.code === 'storage_not_configured' ? t.uploadsUnavailable : t.uploadFailed });
        return null;
      }
      setD(x => ({ ...x }));
    }
    return ids;
  };

  const submit = async (action: 'publish' | 'draft') => {
    setBusy(action); setMsg(null);
    try {
      const mediaAssetIds = await uploadAll();
      if (mediaAssetIds === null) return;
      const body = { kind: d.kind, body: d.body, visibility: d.visibility, businessId: d.businessId, mediaAssetIds, action };
      let status: string | undefined;
      if (d.serverPostId) status = (await api<{ status?: string }>(`/v1/social/posts/${d.serverPostId}`, { method: 'PUT', body })).status;
      else { const r = await api<{ id: string; status?: string }>('/v1/social/posts', { body }); status = r.status; setD(x => ({ ...x, serverPostId: r.id })); }
      // A post with a word on THE NET's review list is kept out of view until a moderator restores it (website RR-54).
      if (action === 'publish' && status === 'held_for_review') { await deleteDraft(d.id); setMsg({ tone: 'info', text: t.postHeld }); }
      else if (action === 'publish') { await deleteDraft(d.id); setMsg({ tone: 'ok', text: t.published }); setTimeout(() => router.back(), 700); }
      else { await deleteDraft(d.id); setMsg({ tone: 'ok', text: t.draftSavedServer }); }
    } catch (e) {
      await saveDraft(d);
      setMsg({ tone: 'error', text: e instanceof ApiError && e.status === 0 ? t.draftSavedDevice : errorText(e, t) });
    } finally { setBusy(null); }
  };

  if (!me) return <Screen><P>{t.errorSignIn}</P><Button title={t.signIn} onPress={() => router.replace('/sign-in')} /></Screen>;
  return (
    <Screen testID="compose" edges={['bottom']}>
      {msg ? <Notice tone={msg.tone} testID="compose-result">{msg.text}</Notice> : null}
      <Eyebrow>{t.postKind}</Eyebrow>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} style={{ marginBottom: 12 }}>
        {[...KINDS, ...(d.media.length ? (['photo', 'video'] as const) : [])].map(k => <Chip key={k} testID={'kind-' + k} label={kindLabel[k]!} active={d.kind === k} onPress={() => setD(x => ({ ...x, kind: k }))} />)}
      </ScrollView>
      <Field label={t.postBody} value={d.body} onChangeText={v => setD(x => ({ ...x, body: v }))} multiline maxLength={5000} testID="compose-body" />
      {me.businesses.length ? <>
        <Eyebrow>{t.postAs}</Eyebrow>
        <Row style={{ marginBottom: 12 }}>
          <Chip label={t.personal} active={!d.businessId} onPress={() => setD(x => ({ ...x, businessId: null }))} />
          {me.businesses.map(b => <Chip key={b.id} label={b.name} active={d.businessId === b.id} onPress={() => setD(x => ({ ...x, businessId: b.id }))} />)}
        </Row>
      </> : null}
      <Eyebrow>{t.visibility}</Eyebrow>
      <Row style={{ marginBottom: 12 }}>
        <Chip testID="vis-members" label={t.membersOnly} active={d.visibility === 'members'} onPress={() => setD(x => ({ ...x, visibility: 'members' }))} />
        <Chip testID="vis-public" label={t.public} active={d.visibility === 'public'} onPress={() => setD(x => ({ ...x, visibility: 'public' }))} />
      </Row>
      <Row>
        <Button small kind="line" title={t.addPhoto} onPress={() => pick(false, false)} />
        <Button small kind="line" title={t.takePhoto} onPress={() => pick(true, false)} />
        <Button small kind="line" title={t.addVideo} onPress={() => pick(false, true)} />
        <Button small kind="line" title={t.recordVideo} onPress={() => pick(true, true)} />
      </Row>
      {d.media.length ? <ScrollView horizontal contentContainerStyle={{ gap: 8 }} style={{ marginVertical: 12 }}>
        {d.media.map((m, i) => <View key={m.uri + i} style={{ width: 96 }}>
          {m.mimeType.startsWith('image/') ? <Image source={{ uri: m.uri }} style={{ width: 96, height: 96, borderRadius: 8 }} /> : <View style={{ width: 96, height: 96, borderRadius: 8, backgroundColor: color.emerald900, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: color.gold400 }}>{t.kindVideo}</Text></View>}
          <Text style={{ fontSize: 11, color: m.state === 'failed' ? color.danger : color.inkSoft }}>{m.state === 'uploading' ? t.uploadPending : m.state === 'failed' ? t.uploadFailed : ''}</Text>
          <Text style={{ fontSize: 12, color: color.gold700 }} onPress={() => setD(x => ({ ...x, media: x.media.filter((_, j) => j !== i) }))}>{t.remove}</Text>
        </View>)}
      </ScrollView> : null}
      <Button testID="compose-publish" title={t.publish} busy={busy === 'publish'} disabled={!!busy || (!d.body.trim() && !d.media.length)} onPress={() => submit('publish')} />
      <Button testID="compose-draft" kind="line" title={t.saveDraft} busy={busy === 'draft'} disabled={!!busy || (!d.body.trim() && !d.media.length)} onPress={() => submit('draft')} />
    </Screen>
  );
}
