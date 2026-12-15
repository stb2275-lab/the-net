import 'server-only';
import { redirect } from 'next/navigation';
import { currentUser } from './api';

/** Every portal page starts here: signed-in members only, with the business they act for. */
export async function portalContext(next = '/portal') {
  const me = await currentUser();
  if (!me) redirect(`/login?next=${encodeURIComponent(next)}`);
  const biz = me.businesses[0] ?? null;
  return { me, biz, firstName: me.user.displayName.split(/\s+/)[0] ?? me.user.displayName };
}
