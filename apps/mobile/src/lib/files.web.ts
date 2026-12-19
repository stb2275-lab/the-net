import * as DocumentPicker from 'expo-document-picker';

export type PickedFile = { name: string; mimeType: string; size: number; base64: string };

/** Web preview: the browser's file chooser, read as base64 for the API. */
export async function pickDocument(): Promise<PickedFile | null> {
  const r = await DocumentPicker.getDocumentAsync({ multiple: false });
  if (r.canceled || !r.assets?.length) return null;
  const a = r.assets[0]!;
  const blob = a.file ?? await (await fetch(a.uri)).blob();
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { name: a.name, mimeType: a.mimeType ?? blob.type ?? 'application/octet-stream', size: buf.length, base64: btoa(bin) };
}

/** Web preview: downloads the bytes as a file. */
export async function saveBytes(fileName: string, bytes: Uint8Array, mimeType: string): Promise<void> {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeType }));
  const a = document.createElement('a'); a.href = url; a.download = fileName; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
