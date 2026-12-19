import Link from 'next/link';

/** Shown to visitors where the preview stops. */
export function JoinTeaser({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="panel dark join-teaser" data-testid="join-teaser">
      <div className="eyebrow">Members only past this point</div>
      <h2>{title}</h2>
      <p>{children}</p>
      <div className="btns"><Link className="btn btn-gold" href="/join">Apply now</Link><Link className="btn btn-line" href="/login">I'm a member, log me in</Link></div>
    </div>
  );
}
