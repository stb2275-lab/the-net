import AsyncStorage from '@react-native-async-storage/async-storage';

// Offline drafts: a post being written is kept on the phone until it is published or saved to the server,
// so a dropped connection or a closed app never loses it.
export type LocalMedia = { uri: string; mimeType: string; bytes: number; name: string; assetId?: string; state: 'pending' | 'uploading' | 'done' | 'failed' };
export type LocalDraft = { id: string; kind: string; body: string; visibility: 'public' | 'members'; businessId: string | null; media: LocalMedia[]; serverPostId?: string; updatedAt: string };

const KEY = 'thenet.drafts';

export async function listDrafts(): Promise<LocalDraft[]> {
  try { return JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]') as LocalDraft[]; } catch { return []; }
}
export async function getDraft(id: string) { return (await listDrafts()).find(d => d.id === id) ?? null; }
export async function saveDraft(d: LocalDraft) {
  const all = (await listDrafts()).filter(x => x.id !== d.id);
  all.unshift({ ...d, updatedAt: new Date().toISOString() });
  await AsyncStorage.setItem(KEY, JSON.stringify(all.slice(0, 50)));
}
export async function deleteDraft(id: string) {
  await AsyncStorage.setItem(KEY, JSON.stringify((await listDrafts()).filter(x => x.id !== id)));
}
export const newDraftId = () => 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
