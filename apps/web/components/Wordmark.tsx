import Link from 'next/link';
export function Wordmark() {
  return (
    <Link href="/" className="mark" aria-label="THE NET home">
      <svg width="34" height="34" viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="20" cy="20" r="18.5" fill="none" stroke="#c9a96e" strokeWidth="1" />
        <path d="M9 14h22M9 20h22M9 26h22M14 9v22M20 9v22M26 9v22" stroke="#c9a96e" strokeWidth=".8" opacity=".55" />
        <circle cx="20" cy="20" r="3.2" fill="#c9a96e" />
      </svg>
      <span><span className="word">THE <b>NET</b></span><span className="sub">DALLAS · FORT WORTH</span></span>
    </Link>
  );
}
