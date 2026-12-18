'use client';
import { useRef } from 'react';

// RR-121 (S25-0482, S25-0483): the member page's story video. The first play counts one view and watching to the end counts one finish,
// each once a day per visitor. The business's own people are not counted (the page leaves out `slug` for them).
export function StoryVideo({ src, slug, name, poster }: { src: string; slug?: string; name: string; poster?: string | null }) {
  const sent = useRef({ play: false, end: false });
  const send = (kind: 'story_video' | 'story_video_complete') => {
    if (!slug) return;
    fetch('/api/view', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, slug }), keepalive: true }).catch(() => {});
  };
  return (
    <figure className="frame" style={{ marginBottom: 20, padding: 0 }} data-testid="story-video">
      <video src={src} poster={poster ?? undefined} controls preload="metadata" playsInline style={{ width: '100%', display: 'block', borderRadius: 'inherit' }}
        aria-label={`${name} story video`}
        onPlay={() => { if (!sent.current.play) { sent.current.play = true; send('story_video'); } }}
        onEnded={() => { if (!sent.current.end) { sent.current.end = true; send('story_video_complete'); } }} />
      <figcaption className="cap">{name} · Story video</figcaption>
    </figure>
  );
}
