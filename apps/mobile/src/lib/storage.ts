import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

// The session token lives in the iOS Keychain or Android Keystore through expo-secure-store.
// The web preview has no keychain, so it keeps the token for the browser tab only.
const KEY = 'thenet.session';

export async function getToken(): Promise<string | null> {
  if (Platform.OS === 'web') return globalThis.sessionStorage?.getItem(KEY) ?? null;
  return SecureStore.getItemAsync(KEY);
}
export async function setToken(token: string | null) {
  if (Platform.OS === 'web') { if (token) globalThis.sessionStorage?.setItem(KEY, token); else globalThis.sessionStorage?.removeItem(KEY); return; }
  if (token) await SecureStore.setItemAsync(KEY, token, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  else await SecureStore.deleteItemAsync(KEY);
}

export async function getPref<T>(key: string, fallback: T): Promise<T> {
  try { const v = await AsyncStorage.getItem('thenet.pref.' + key); return v == null ? fallback : JSON.parse(v) as T; } catch { return fallback; }
}
export async function setPref(key: string, value: unknown) {
  await AsyncStorage.setItem('thenet.pref.' + key, JSON.stringify(value));
}

/** Last good copy of a screen's data, shown when the phone is offline. Never holds private message bodies. */
export async function cacheGet<T>(key: string): Promise<T | null> {
  try { const v = await AsyncStorage.getItem('thenet.cache.' + key); return v ? JSON.parse(v) as T : null; } catch { return null; }
}
export async function cacheSet(key: string, value: unknown) {
  try { await AsyncStorage.setItem('thenet.cache.' + key, JSON.stringify(value)); } catch { /* storage full: skip the cache */ }
}
export async function clearUserData() {
  const keys = (await AsyncStorage.getAllKeys()).filter(k => k.startsWith('thenet.cache.') || k.startsWith('thenet.drafts'));
  if (keys.length) await AsyncStorage.multiRemove(keys);
}
