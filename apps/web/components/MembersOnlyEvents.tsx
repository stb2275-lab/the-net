import Link from 'next/link';
import { api } from '@/lib/api';

// Click test W-12: a visitor sees how many upcoming events are open to members only (a count, never titles), so the calendar does not read as empty.
export async function membersOnlyCount() {
  const r = await api<{ count: number }>('/v1/events/members-only-count', { auth: false });
  return r.ok ? r.data.count : 0;
}
export function MembersOnlyLine({ count }: { count: number }) {
  if (!count) return null;
  return <p className="notice" data-testid="members-only-events">{count === 1 ? 'One more event coming up is' : `${count} more events coming up are`} open to members only. Members see {count === 1 ? 'it' : 'them'} on the Events page after signing in. <Link href="/join">Join THE NET</Link> or <Link href="/login?next=/portal/events">sign in</Link>.</p>;
}
