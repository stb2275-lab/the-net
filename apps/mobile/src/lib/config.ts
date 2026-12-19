import Constants from 'expo-constants';

// The API address comes from EXPO_PUBLIC_API_URL at build time. Development builds fall back to a local API.
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');
export const ASSOCIATION = process.env.EXPO_PUBLIC_ASSOCIATION ?? 'the-net';
export const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL ?? 'https://thenetdfw.com').replace(/\/$/, '');
export const APP_VERSION = Constants.expoConfig?.version ?? '0.1.0';
/** Hosts besides thenetdfw.com whose links the app opens in-app, for development against a local website. */
export const EXTRA_LINK_HOSTS = (process.env.EXPO_PUBLIC_EXTRA_LINK_HOSTS ?? '').split(',').map((s: string) => s.trim()).filter(Boolean);
