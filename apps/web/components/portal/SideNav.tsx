'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { Icon, type IconName } from '../Icon';

// RR-167 (audit N-01): each entry carries a one-line description, shown on hover on a computer and under the name in the open phone menu.
// Steven, 16 December 2026: the sidebar has to line up in proper order and flow. Groups follow a member's day:
// what needs me, my page, working with other members, events and learning, running the business, funding, the association, my account.
export const PORTAL: { group: string; links: { href: string; label: string; icon: IconName; hint?: string }[] }[] = [
  { group: 'Start here', links: [
    { href: '/portal', label: 'Home', icon: 'home', hint: 'What needs you today' }, { href: '/portal/notifications', label: 'Notifications', icon: 'bell', hint: 'Everything sent to you, newest first' },
    { href: '/portal/messages', label: 'Messages', icon: 'mail', hint: 'Private messages with other members' }, { href: '/portal/saved', label: 'Saved', icon: 'check', hint: 'Posts, members and offers you kept' } ] },
  { group: 'My page', links: [
    { href: '/portal/profile', label: 'My Profile', icon: 'user', hint: 'What members and visitors see about your business' }, { href: '/portal/card', label: 'Business Card', icon: 'share', hint: 'A card people open from your QR code' }, { href: '/portal/brand-kit', label: 'Brand Kit', icon: 'library', hint: 'Your logo, colors, fonts and voice in one place' }, { href: '/portal/promotion', label: 'Weekly Promotion', icon: 'sponsor', hint: 'Ask to be featured on everyone\'s Home page' }, { href: '/portal/storefront', label: 'Storefront', icon: 'store', hint: 'Products and services shown on your page' },
    { href: '/portal/inquiries', label: 'Inquiries and Bookings', icon: 'exchange', hint: 'Questions and bookings from your storefront' }, { href: '/portal/feed', label: 'THE NET Feed', icon: 'feed', hint: 'Share news, offers and wins with the network' },
    { href: '/portal/publishing', label: 'Publishing Calendar', icon: 'calendar', hint: 'What you are posting and hosting, by day' } ] },
  { group: 'Members', links: [
    { href: '/portal/members', label: 'Members and Map', icon: 'members', hint: 'Find any member by business, industry or city' }, { href: '/portal/database', label: 'Member Database', icon: 'database', hint: 'Members to support this month' },
    { href: '/portal/networking', label: 'Networking', icon: 'members', hint: 'Your results and who to meet this week' }, { href: '/portal/introductions', label: 'Introductions', icon: 'join', hint: 'Ask a member to connect you with someone' }, { href: '/portal/connections', label: 'Collaborations', icon: 'exchange', hint: 'Invite a member business to work with you on something' }, { href: '/portal/referrals', label: 'Referrals', icon: 'exchange', hint: 'Send business to a member and see what was sent to you' },
    { href: '/portal/network', label: 'Business Exchange', icon: 'share', hint: 'Quotes, jobs, one-to-ones and trades' }, { href: '/portal/offers', label: 'Member Offers', icon: 'store', hint: 'Savings members give each other' }, { href: '/portal/share', label: 'Share Kit', icon: 'share', hint: 'Ready posts about members to share' }, { href: '/portal/rooms', label: 'Collaboration Rooms', icon: 'rooms', hint: 'Work together in industry and project rooms' },
    { href: '/portal/scoreboard', label: 'Share Scoreboard', icon: 'chart', hint: 'Businesses ranked by shares given this month' }, { href: '/portal/communities', label: 'Industry Communities', icon: 'community', hint: 'Groups for your industries' } ] },
  { group: 'Events and learning', links: [
    { href: '/portal/events', label: 'Events', icon: 'calendar', hint: 'Host, find and register for events' }, { href: '/portal/community', label: 'Community hub', icon: 'community', hint: 'Courses, discussions, the map and levels for the whole network' },
    { href: '/portal/classroom', label: 'Classroom', icon: 'academy', hint: 'Courses, lessons and quizzes' }, { href: '/portal/incubator', label: 'Incubator', icon: 'academy', hint: 'Training for new business owners, and mentoring them' }, { href: '/portal/interviews', label: 'Interviews', icon: 'mic', hint: 'Ask to be featured in Spotlight of the Month' },
    { href: '/portal/library', label: 'Content Library', icon: 'library', hint: 'Photos, clips and stories about your business' }, { href: '/portal/whiteboard', label: 'Whiteboard', icon: 'share', hint: 'Plan on a shared board; room boards are inside each room' } ] },
  { group: 'Run my business', links: [
    { href: '/portal/crm', label: 'CRM', icon: 'crm', hint: 'Your private customer list and deals' }, { href: '/portal/workflows', label: 'Automations', icon: 'workflow', hint: 'Routine follow-up done for you' },
    { href: '/portal/agents', label: 'AI Agents', icon: 'ai', hint: 'Assistants that draft work for you to review' }, { href: '/portal/numbers', label: 'Member-to-Member Revenue', icon: 'chart', hint: 'Revenue from members you met here' },
    { href: '/portal/monthly-reports', label: 'Monthly Reports', icon: 'library', hint: 'Your month in numbers' }, { href: '/portal/reports', label: 'Industry Reports', icon: 'chart', hint: 'How your industry is doing' }, { href: '/workforce', label: 'Tax Credit Workforce', icon: 'members', hint: 'Hiring second chance workers: tax credit, bond, who to call' } ] },
  { group: 'Funding and contracts', links: [
    { href: '/portal/grants', label: 'Grant Agent', icon: 'award', hint: 'Find and prepare grant applications' }, { href: '/portal/bids', label: 'Government Bids', icon: 'crest', hint: 'Track public contract opportunities' },
    { href: '/portal/sponsors', label: 'Sponsors', icon: 'sponsor', hint: 'Sponsor THE NET or manage your sponsorship' } ] },
  { group: 'Association', links: [
    { href: '/portal/governance', label: 'Governance', icon: 'crest', hint: 'Votes, rules and records of the association' }, { href: '/portal/moderation', label: 'Moderation', icon: 'check', hint: 'Reports and take-downs for leaders' },
    { href: '/portal/leadership', label: 'Leadership', icon: 'mail', hint: 'Messages and tools for leaders' }, { href: '/portal/admin', label: 'Admin Console', icon: 'lock', hint: 'Office tools for administrators' } ] },
  { group: 'My account', links: [
    { href: '/portal/settings', label: 'Membership and Settings', icon: 'user', hint: 'Membership, notifications and account' }, { href: '/portal/payments', label: 'Payments', icon: 'store', hint: 'Dues and payment records' } ] },
];

// Click test W-01: an applicant who has not paid sees only these pages. W-02: Admin Console and Moderation show only to office staff.
export const UNPAID_OPEN = ['/portal', '/portal/notifications', '/portal/profile', '/portal/incubator', '/portal/settings', '/portal/payments', '/portal/team-accept', '/portal/appeal', '/portal/sponsors'];
const STAFF_ONLY = ['/portal/admin', '/portal/moderation'];
// The leadership portal checks its own access (only leaders the office named), so it is not closed by the dues gate; it is not added to the menu.
const GATE_OPEN = [...UNPAID_OPEN, '/portal/leadership'];
export const openToUnpaid = (path: string) => GATE_OPEN.some(h => h === '/portal' ? path === '/portal' : path === h || path.startsWith(h + '/'));
export function SideNav({ name, business, limited = false, staff = false }: { name: string; business: string | null; limited?: boolean; staff?: boolean }) {
  const path = usePathname();
  const groups = PORTAL.map(g => ({ ...g, links: g.links.filter(l => (staff || !STAFF_ONLY.includes(l.href)) && (!limited || UNPAID_OPEN.includes(l.href))) })).filter(g => g.links.length);
  const [open, setOpen] = useState(false);
  const current = groups.flatMap(g => g.links).filter(l => l.href === '/portal' ? path === '/portal' : path.startsWith(l.href)).sort((a, b) => b.href.length - a.href.length)[0];
  return (
    <aside className={`side${open ? ' open' : ''}`} aria-label="Member portal">
      <div className="who"><b>{name}</b><span className="small">{business ?? 'No business yet'}</span></div>
      <button type="button" className="side-toggle" aria-expanded={open} aria-controls="portal-nav" onClick={() => setOpen(!open)}>
        <span><span className="small">Member portal</span><b>{current?.label ?? 'Menu'}</b></span><Icon name={open ? 'close' : 'menu'} size={18} />
      </button>
      <nav id="portal-nav" onClick={() => setOpen(false)}>
        {groups.map(g => (
          <div key={g.group} style={{ display: 'contents' }}>
            <div className="grp">{g.group}</div>
            {g.links.map(l => (
              <Link key={l.href} href={l.href} title={l.hint} aria-current={(l.href === '/portal' ? path === '/portal' : path.startsWith(l.href)) ? 'page' : undefined}>
                <Icon name={l.icon} size={18} /><span>{l.label}{l.hint ? <span className="hint" data-testid="nav-hint">{l.hint}</span> : null}</span>
              </Link>
            ))}
          </div>
        ))}
        <a href="#" onClick={async e => { e.preventDefault(); await fetch('/api/session', { method: 'DELETE' }); window.location.href = '/'; }}><Icon name="logout" size={18} />Sign out</a>
      </nav>
    </aside>
  );
}
