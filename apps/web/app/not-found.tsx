import Link from 'next/link';

export default function NotFound() {
  return (
    <section className="ivory section">
      <div className="wrap" style={{ textAlign: 'center' }}>
        <div className="eyebrow">Page not found</div>
        <h1>This page is not part of the club</h1>
        <p className="muted">The address may have changed. Start from the home page or the member directory.</p>
        <p><Link className="btn btn-gold" href="/">Home</Link> <Link className="btn btn-line" href="/members">Members</Link></p>
      </div>
    </section>
  );
}
