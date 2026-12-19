import { ApiError } from './api';
import type { Strings } from './strings';

/** Turns an API error into words for the member. Server messages are already written for people, so they are shown when present. */
export function errorText(e: unknown, t: Strings): string {
  if (!(e instanceof ApiError)) return t.errorGeneric;
  if (e.status === 0) return t.errorNetwork;
  if (e.code === 'invalid_credentials') return t.invalidCredentials;
  if (e.code === 'account_locked') return t.accountLocked;
  if (e.code === 'email_taken') return t.emailTaken;
  if (e.code === 'prohibited_content') return t.prohibitedContent;
  if (e.code === 'password_invalid') return t.passwordWrong;
  if (e.status === 401) return t.errorSignIn;
  if (e.code === 'members_only' || e.code === 'not_active_member') return e.message && e.message !== e.code ? e.message : t.errorMembersOnly;
  if (e.message && e.message !== e.code) return e.message;
  // Website RR-194 (click test W-08): an error with no sentence still names what failed, in words, never as a bare code.
  const words = (e.code ?? '').replace(/_/g, ' ').trim();
  return words ? t.errorCode.replace('{c}', words) : t.errorGeneric;
}
