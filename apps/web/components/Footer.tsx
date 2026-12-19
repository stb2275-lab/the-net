import Link from 'next/link';
import { Wordmark } from './Wordmark';
export function Footer() {
  return (
    <footer className="foot">
      <div className="wrap">
        <div className="cols">
          <div>
            <Wordmark />
            <p className="small" style={{ marginTop: 16, maxWidth: 320 }}>A business network ecosystem for Dallas and Fort Worth. Members place each other on their platforms and in front of each other's audiences.</p>
          </div>
          <div><h4>The network</h4><Link href="/about">About THE NET</Link><Link href="/members">Member directory</Link><Link href="/search">Search</Link><Link href="/events">Events</Link><Link href="/join">Apply</Link><Link href="/contact">Contact</Link></div>
          <div><h4>Grow</h4><Link href="/community">Community</Link><Link href="/communities">Industry Communities</Link><Link href="/social">THE NET Social</Link><Link href="/government-bids">Government Bidding</Link><Link href="/grant-opportunities">Grant Opportunities</Link><Link href="/academy">Academy</Link><Link href="/incubator">Incubator</Link><Link href="/workforce">Tax Credit Workforce</Link><Link href="/exchange">Business Exchange</Link><Link href="/impact">Economic impact</Link></div>
          <div><h4>Visibility</h4><Link href="/spotlight">Spotlight</Link><Link href="/media">Event Gallery</Link><Link href="/products">Products and Services</Link><Link href="/sponsors">Sponsors</Link><Link href="/scoreboard">Share Scoreboard</Link><Link href="/login">Member login</Link><Link href="/leadership">Leadership login</Link></div>
        </div>
        <div className="base"><span>TheNetDFW.com</span><span>Visibility first, Dallas–Fort Worth</span></div>
      </div>
    </footer>
  );
}
