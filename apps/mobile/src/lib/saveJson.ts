import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

/** Writes a JSON copy to the phone's cache and opens the share sheet so the member can keep it (Files, mail, AirDrop). */
export async function saveJson(fileName: string, data: unknown): Promise<void> {
  const f = new File(Paths.cache, fileName);
  if (f.exists) f.delete();
  f.create();
  f.write(JSON.stringify(data, null, 2));
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(f.uri, { mimeType: 'application/json', dialogTitle: fileName, UTI: 'public.json' });
}
