'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { Icon } from './Icon';
import { Wordmark } from './Wordmark';

const LINKS = [
  { href: '/members', label: 'Members' }, { href: '/events', label: 'Events' }, { href: '/community', label: 'Community' },
  { href: '/exchange', label: 'Exchange' }, { href: '/media', label: 'Event Gallery' }, { href: '/sponsors', label: 'Sponsors' },
  { href: '/scoreboard', label: 'Scoreboard' }, { href: '/search', label: 'Search' },
];

export function Header({ signedIn }: { signedIn: boolean }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  return (
    <header className="bar">
      <a className="skip" href="#main">Skip to content</a>
      <div className="wrap">
        <Wordmark />
        {signedIn ? null : <Link className="btn btn-gold bar-join" href="/join">Join</Link>}
        <button className="menu-btn" aria-expanded={open} aria-controls="site-nav" aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen(!open)}>
          <Icon name={open ? 'close' : 'menu'} />
        </button>
        <nav id="site-nav" className={`nav${open ? ' open' : ''}`} aria-label="Main" onClick={() => setOpen(false)}>
          {LINKS.map(l => <Link key={l.href} href={l.href} aria-current={path.startsWith(l.href) ? 'page' : undefined}>{l.label}</Link>)}
          {signedIn ? <Link href="/portal" aria-current={path.startsWith('/portal') ? 'page' : undefined}>Member portal</Link> : <Link href="/login">Member login</Link>}
          {signedIn ? null : <Link className="btn btn-gold" href="/join">Apply for membership</Link>}
        </nav>
      </div>
    </header>
  );
}
