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
  // Website RR-196 (click test W-07): a refused field is named, such as "Some fields are missing or invalid. Check these: phone."
  if (e.code === 'invalid_input' && e.fields?.length) {
    const names = [...new Set(e.fields.map(f => f.path.split('/').filter(x => x && !/^\d+$/.test(x)).pop() ?? '').filter(Boolean)
      .map(n => n.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase()))];
    if (names.length) return t.errorFields.replace('{f}', names.join(', '));
  }
  if (e.message && e.message !== e.code) return e.message;
  // Website RR-194 (click test W-08): an error with no sentence still names what failed, in words, never as a bare code.
  const words = (e.code ?? '').replace(/_/g, ' ').trim();
  return words ? t.errorCode.replace('{c}', words) : t.errorGeneric;
}
