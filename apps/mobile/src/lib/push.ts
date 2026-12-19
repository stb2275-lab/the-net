import { Platform } from 'react-native';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { api } from './api';
import { getPref, setPref } from './storage';

export type PushState = 'on' | 'off' | 'denied' | 'unsupported';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: true }),
});

/**
 * Registers this phone's Expo push token with THE NET so the member's notification preferences can reach it.
 * The API decides what is sent; THE NET communications stay in outbox-only mode until an administrator turns sending on.
 */
export async function enablePush(): Promise<PushState> {
  if (Platform.OS === 'web' || !Device.isDevice) return 'unsupported';
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) return 'unsupported';
  if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('default', { name: 'THE NET', importance: Notifications.AndroidImportance.DEFAULT, lightColor: '#c9a96e' });
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return 'denied';
  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  await api('/v1/notifications/devices', { body: { expoPushToken: token, platform: Platform.OS === 'ios' ? 'ios' : 'android' } });
  await setPref('pushToken', token);
  return 'on';
}

export async function disablePush() {
  const token = await getPref<string | null>('pushToken', null);
  if (token) { try { await api('/v1/notifications/devices', { method: 'DELETE', body: { expoPushToken: token } }); } catch { /* signed out already */ } }
  await setPref('pushToken', null);
}

export async function pushState(): Promise<PushState> {
  if (Platform.OS === 'web' || !Device.isDevice) return 'unsupported';
  return (await getPref<string | null>('pushToken', null)) ? 'on' : 'off';
}
