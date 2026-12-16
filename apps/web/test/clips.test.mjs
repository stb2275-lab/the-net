// Event Gallery plays clips from YouTube and other socials (Steven 2026-12-16: "link it to youtube", "and other socials").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const src = ts.transpileModule(readFileSync(new URL('../lib/clips.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { clipPlayer } = await import('data:text/javascript,' + encodeURIComponent(src));

test('each platform gives its own player address', () => {
  const cases = [
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'YouTube', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ?t=5', 'YouTube', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'],
    ['https://www.youtube.com/shorts/dQw4w9WgXcQ', 'YouTube', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'],
    ['https://vimeo.com/76979871', 'Vimeo', 'https://player.vimeo.com/video/76979871'],
    ['https://www.loom.com/share/abc123def456', 'Loom', 'https://www.loom.com/embed/abc123def456'],
    ['https://www.tiktok.com/@thenet/video/7234567890123456789', 'TikTok', 'https://www.tiktok.com/embed/v2/7234567890123456789'],
    ['https://www.instagram.com/reel/Cx1Ab2Cd3Ef/', 'Instagram', 'https://www.instagram.com/reel/Cx1Ab2Cd3Ef/embed'],
    ['https://www.facebook.com/thenet/videos/1234567890/', 'Facebook', 'https://www.facebook.com/plugins/video.php?href=' + encodeURIComponent('https://www.facebook.com/thenet/videos/1234567890/') + '&show_text=false'],
  ];
  for (const [u, platform, player] of cases) assert.deepEqual([clipPlayer(u)?.platform, clipPlayer(u)?.src], [platform, player], u);
});

test('LinkedIn and X open on their own site, and unknown or unsafe links are not played', () => {
  assert.deepEqual(clipPlayer('https://www.linkedin.com/posts/thenet-123'), { platform: 'LinkedIn', src: null, tall: false });
  assert.equal(clipPlayer('https://x.com/thenet/status/1')?.src, null);
  for (const u of ['https://evil.example/watch?v=dQw4w9WgXcQ', 'http://www.youtube.com/watch?v=dQw4w9WgXcQ', 'not a link']) assert.equal(clipPlayer(u), null, u);
});
