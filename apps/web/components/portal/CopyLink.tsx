'use client';
import { useState } from 'react';

/** A Copy link button with a short confirmation. */
export function CopyLink({ text, label = 'Copy link' }: { text: string; label?: string }) {
  const [note, setNote] = useState('');
  return (
    <span>
      <button type="button" className="btn btn-line" onClick={async () => {
        try { await navigator.clipboard.writeText(text); setNote('Link copied.'); } catch { setNote('Copying is blocked in this browser. Select the link and copy it.'); }
      }}>{label}</button>{note ? <span className="small muted" role="status" style={{ marginLeft: 8 }}>{note}</span> : null}
    </span>
  );
}
