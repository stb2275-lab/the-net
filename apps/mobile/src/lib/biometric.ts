import { Platform } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { getPref, setPref } from './storage';

export async function biometricAvailable() {
  if (Platform.OS === 'web') return false;
  return (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
}
export const biometricEnabled = () => getPref<boolean>('biometric', false);
export async function setBiometric(on: boolean, prompt: string) {
  if (on) {
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: prompt });
    if (!r.success) return false;
  }
  await setPref('biometric', on);
  return true;
}
export async function unlock(prompt: string) {
  const r = await LocalAuthentication.authenticateAsync({ promptMessage: prompt });
  return r.success;
}
