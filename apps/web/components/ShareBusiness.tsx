'use client';
import { useState } from 'react';
import { Icon } from '@/components/Icon';

// RR-123 (S25-0101): Share My Business on a member page. Uses the device's share sheet where there is one, otherwise copies the page link.
export function ShareBusiness({ url, name }: { url: string; name: string }) {
  const [note, setNote] = useState('');
  return (
    <>
      <button type="button" className="btn btn-quiet btn-block" data-testid="share-business" onClick={async () => {
        const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
        if (nav.share) { try { await nav.share({ title: name, text: `${name} on THE NET`, url }); setNote(''); return; } catch (e) { if ((e as Error)?.name === 'AbortError') return; } }
        try { await navigator.clipboard.writeText(url); setNote('Link copied. Paste it anywhere to share this business.'); }
        catch { setNote(`Copying is blocked in this browser. Share this link: ${url}`); }
      }}><Icon name="share" size={16} />Share My Business</button>
      {note ? <span className="small muted" role="status" data-testid="share-business-note" style={{ gridColumn: '1 / -1' }}>{note}</span> : null}
    </>
  );
}
