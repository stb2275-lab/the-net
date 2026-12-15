'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Icon, type IconName } from '../Icon';

export const PORTAL: { group: string; links: { href: string; label: string; icon: IconName }[] }[] = [
  { group: 'My network', links: [
    { href: '/portal', label: 'Home', icon: 'home' }, { href: '/portal/profile', label: 'My Profile', icon: 'user' },
    { href: '/portal/notifications', label: 'Notifications', icon: 'bell' }, { href: '/portal/saved', label: 'Saved', icon: 'check' },
    { href: '/portal/messages', label: 'Messages', icon: 'mail' }, { href: '/portal/introductions', label: 'Introductions', icon: 'join' }, { href: '/portal/members', label: 'Members and Map', icon: 'members' },
    { href: '/portal/database', label: 'Member Database', icon: 'database' }, { href: '/portal/referrals', label: 'Referrals', icon: 'exchange' },
    { href: '/portal/network', label: 'Business Exchange', icon: 'share' }, { href: '/portal/rooms', label: 'Collaboration Rooms', icon: 'rooms' },
    { href: '/portal/events', label: 'Events', icon: 'calendar' }, { href: '/portal/community', label: 'Community', icon: 'community' },
    { href: '/portal/classroom', label: 'Classroom', icon: 'academy' }, { href: '/portal/scoreboard', label: 'Share Scoreboard', icon: 'chart' },
    { href: '/portal/library', label: 'Content Library', icon: 'library' }, { href: '/portal/whiteboard', label: 'Whiteboard', icon: 'share' }, { href: '/portal/interviews', label: 'Interviews', icon: 'mic' },
    { href: '/portal/sponsors', label: 'Sponsors', icon: 'sponsor' } ] },
  { group: 'My business', links: [
    { href: '/portal/feed', label: 'THE NET Feed', icon: 'feed' }, { href: '/portal/crm', label: 'CRM', icon: 'crm' },
    { href: '/portal/workflows', label: 'Automations', icon: 'workflow' }, { href: '/portal/publishing', label: 'Publishing Calendar', icon: 'calendar' },
    { href: '/portal/storefront', label: 'Storefront', icon: 'store' }, { href: '/portal/inquiries', label: 'Inquiries and Bookings', icon: 'exchange' },
    { href: '/portal/numbers', label: 'My Numbers', icon: 'chart' }, { href: '/portal/impact', label: 'Business Impact', icon: 'impact' },
    { href: '/portal/grants', label: 'Grant Agent', icon: 'award' }, { href: '/portal/bids', label: 'Government Bids', icon: 'crest' }, { href: '/portal/reports', label: 'Industry Reports', icon: 'chart' }, { href: '/portal/agents', label: 'AI Agents', icon: 'ai' } ] },
  { group: 'Association', links: [
    { href: '/portal/governance', label: 'Governance', icon: 'crest' }, { href: '/portal/moderation', label: 'Moderation', icon: 'check' },
    { href: '/portal/admin', label: 'Admin Console', icon: 'lock' }, { href: '/portal/settings', label: 'Membership and Settings', icon: 'user' } ] },
];

export function SideNav({ name, business }: { name: string; business: string | null }) {
  const path = usePathname();
  return (
    <aside className="side" aria-label="Member portal">
      <div className="who"><b>{name}</b><span className="small">{business ?? 'No business yet'}</span></div>
      <nav>
        {PORTAL.map(g => (
          <div key={g.group} style={{ display: 'contents' }}>
            <div className="grp">{g.group}</div>
            {g.links.map(l => (
              <Link key={l.href} href={l.href} aria-current={(l.href === '/portal' ? path === '/portal' : path.startsWith(l.href)) ? 'page' : undefined}>
                <Icon name={l.icon} size={18} />{l.label}
              </Link>
            ))}
          </div>
        ))}
        <a href="#" onClick={async e => { e.preventDefault(); await fetch('/api/session', { method: 'DELETE' }); window.location.href = '/'; }}><Icon name="logout" size={18} />Sign out</a>
      </nav>
    </aside>
  );
}
