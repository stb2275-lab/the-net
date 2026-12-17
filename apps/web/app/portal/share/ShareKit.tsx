'use client';
import { useState } from 'react';
import { getTrackedLink, logShareIntent } from './actions';

// Copy caption, copy link, download the approved asset, and share on the member's own account (native share where the device has it, otherwise
// the channel's own share page). Nothing is posted for the member.
const CHANNELS: [string, string, (u: string, c: string) => string][] = [
  ['linkedin', 'LinkedIn', u => `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(u)}`],
  ['facebook', 'Facebook', u => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(u)}`],
  ['x', 'X', (u, c) => `https://twitter.com/intent/tweet?text=${encodeURIComponent(c)}&url=${encodeURIComponent(u)}`],
  ['email', 'Email', (u, c) => `mailto:?subject=${encodeURIComponent('From THE NET')}&body=${encodeURIComponent(`${c}\n\n${u}`)}`],
];

export function ShareKit({ itemId, businessId, title, caption, assetUrl, link: first }: { itemId: string; businessId: string; title: string; caption: string; assetUrl: string; link: string | null }) {
  const [link, setLink] = useState(first);
  const [note, setNote] = useState('');
  const [fallback, setFallback] = useState(false);
  const ensure = async () => { if (link) return link; const l = await getTrackedLink(itemId, businessId); if (l) setLink(l); return l; };
  const copy = async (text: string, action: string, done: string) => {
    try { await navigator.clipboard.writeText(text); setNote(done); } catch { setNote('Copying is blocked in this browser. Select the text and copy it.'); }
    await logShareIntent(itemId, businessId, action);
  };
  return (
    <div className="share-kit">
      <label className="fld"><span>Your share link</span><input readOnly value={link ?? 'Made when you first copy or share'} aria-label="Your share link" /></label>
      <div className="btns">
        <button type="button" className="btn btn-gold" onClick={async () => { const l = await ensure(); await copy(`${caption}${l ? ' ' + l : ''}`.trim(), 'copy_caption', 'Caption copied with your link.'); }}>Copy caption</button>
        <button type="button" className="btn btn-line" onClick={async () => { const l = await ensure(); if (l) await copy(l, 'copy_link', 'Link copied.'); else setNote('This item can no longer be shared.'); }}>Copy link</button>
        <a className="btn btn-line" href={assetUrl} target="_blank" rel="noopener noreferrer" download onClick={() => { void logShareIntent(itemId, businessId, 'download'); }}>Download</a>
        <button type="button" className="btn btn-dark" onClick={async () => {
          const l = await ensure(); if (!l) { setNote('This item can no longer be shared.'); return; }
          if (typeof navigator !== 'undefined' && 'share' in navigator) {
            try { await navigator.share({ title, text: caption, url: l }); await logShareIntent(itemId, businessId, 'native_share'); setNote('Shared from your device. Record the post below once it is live.'); return; } catch { /* cancelled or unavailable: show the channels */ }
          }
          setFallback(true);
        }}>Share</button>
      </div>
      {fallback ? <div className="btns" aria-label="Share on a channel">{CHANNELS.map(([k, label, url]) => (
        <a key={k} className="btn btn-quiet" href={link ? url(link, caption) : '#'} target="_blank" rel="noopener noreferrer" onClick={() => { void logShareIntent(itemId, businessId, 'channel', k); }}>{label}</a>))}</div> : null}
      {note ? <p className="small" role="status">{note}</p> : null}
    </div>
  );
}
