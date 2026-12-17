import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

export type PickedFile = { name: string; mimeType: string; size: number; base64: string };

/** Lets the member choose one document from the phone and reads it as base64 for the API. Returns null when they cancel. */
export async function pickDocument(): Promise<PickedFile | null> {
  const r = await DocumentPicker.getDocumentAsync({ multiple: false, copyToCacheDirectory: true });
  if (r.canceled || !r.assets?.length) return null;
  const a = r.assets[0]!;
  const f = new File(a.uri);
  return { name: a.name, mimeType: a.mimeType ?? 'application/octet-stream', size: a.size ?? f.size ?? 0, base64: await f.base64() };
}

/** Saves downloaded bytes to the phone's cache and opens the share sheet so the member can open or keep the file. */
export async function saveBytes(fileName: string, bytes: Uint8Array, mimeType: string): Promise<void> {
  const f = new File(Paths.cache, fileName.replace(/[\\/]/g, '_'));
  if (f.exists) f.delete();
  f.create();
  f.write(bytes);
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(f.uri, { mimeType, dialogTitle: fileName });
}
