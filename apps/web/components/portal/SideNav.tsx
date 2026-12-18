'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { Icon, type IconName } from '../Icon';

// Steven, 16 December 2026: the sidebar has to line up in proper order and flow. Groups follow a member's day:
// what needs me, my page, working with other members, events and learning, running the business, funding, the association, my account.
export const PORTAL: { group: string; links: { href: string; label: string; icon: IconName }[] }[] = [
  { group: 'Start here', links: [
    { href: '/portal', label: 'Home', icon: 'home' }, { href: '/portal/notifications', label: 'Notifications', icon: 'bell' },
    { href: '/portal/messages', label: 'Messages', icon: 'mail' }, { href: '/portal/saved', label: 'Saved', icon: 'check' } ] },
  { group: 'My page', links: [
    { href: '/portal/profile', label: 'My Profile', icon: 'user' }, { href: '/portal/card', label: 'Business Card', icon: 'share' }, { href: '/portal/brand-kit', label: 'Brand Kit', icon: 'library' }, { href: '/portal/promotion', label: 'Weekly Promotion', icon: 'sponsor' }, { href: '/portal/storefront', label: 'Storefront', icon: 'store' },
    { href: '/portal/inquiries', label: 'Inquiries and Bookings', icon: 'exchange' }, { href: '/portal/feed', label: 'THE NET Feed', icon: 'feed' },
    { href: '/portal/publishing', label: 'Publishing Calendar', icon: 'calendar' } ] },
  { group: 'Members', links: [
    { href: '/portal/members', label: 'Members and Map', icon: 'members' }, { href: '/portal/database', label: 'Member Database', icon: 'database' },
    { href: '/portal/networking', label: 'Networking', icon: 'members' }, { href: '/portal/introductions', label: 'Introductions', icon: 'join' }, { href: '/portal/referrals', label: 'Referrals', icon: 'exchange' },
    { href: '/portal/network', label: 'Business Exchange', icon: 'share' }, { href: '/portal/offers', label: 'Member Offers', icon: 'store' }, { href: '/portal/share', label: 'Share Kit', icon: 'share' }, { href: '/portal/rooms', label: 'Collaboration Rooms', icon: 'rooms' },
    { href: '/portal/scoreboard', label: 'Share Scoreboard', icon: 'chart' }, { href: '/portal/communities', label: 'Industry Communities', icon: 'community' } ] },
  { group: 'Events and learning', links: [
    { href: '/portal/events', label: 'Events', icon: 'calendar' }, { href: '/portal/community', label: 'Community', icon: 'community' },
    { href: '/portal/classroom', label: 'Classroom', icon: 'academy' }, { href: '/portal/interviews', label: 'Interviews', icon: 'mic' },
    { href: '/portal/library', label: 'Content Library', icon: 'library' }, { href: '/portal/whiteboard', label: 'Whiteboard', icon: 'share' } ] },
  { group: 'Run my business', links: [
    { href: '/portal/crm', label: 'CRM', icon: 'crm' }, { href: '/portal/workflows', label: 'Automations', icon: 'workflow' },
    { href: '/portal/agents', label: 'AI Agents', icon: 'ai' }, { href: '/portal/numbers', label: 'Member-to-Member Revenue', icon: 'chart' },
    { href: '/portal/monthly-reports', label: 'Monthly Reports', icon: 'library' }, { href: '/portal/reports', label: 'Industry Reports', icon: 'chart' } ] },
  { group: 'Funding and contracts', links: [
    { href: '/portal/grants', label: 'Grant Agent', icon: 'award' }, { href: '/portal/bids', label: 'Government Bids', icon: 'crest' },
    { href: '/portal/sponsors', label: 'Sponsors', icon: 'sponsor' } ] },
  { group: 'Association', links: [
    { href: '/portal/governance', label: 'Governance', icon: 'crest' }, { href: '/portal/moderation', label: 'Moderation', icon: 'check' },
    { href: '/portal/leadership', label: 'Leadership', icon: 'mail' }, { href: '/portal/admin', label: 'Admin Console', icon: 'lock' } ] },
  { group: 'My account', links: [
    { href: '/portal/settings', label: 'Membership and Settings', icon: 'user' }, { href: '/portal/payments', label: 'Payments', icon: 'store' } ] },
];

export function SideNav({ name, business }: { name: string; business: string | null }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const current = PORTAL.flatMap(g => g.links).filter(l => l.href === '/portal' ? path === '/portal' : path.startsWith(l.href)).sort((a, b) => b.href.length - a.href.length)[0];
  return (
    <aside className={`side${open ? ' open' : ''}`} aria-label="Member portal">
      <div className="who"><b>{name}</b><span className="small">{business ?? 'No business yet'}</span></div>
      <button type="button" className="side-toggle" aria-expanded={open} aria-controls="portal-nav" onClick={() => setOpen(!open)}>
        <span><span className="small">Member portal</span><b>{current?.label ?? 'Menu'}</b></span><Icon name={open ? 'close' : 'menu'} size={18} />
      </button>
      <nav id="portal-nav" onClick={() => setOpen(false)}>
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
