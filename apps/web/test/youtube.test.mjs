// Event Gallery plays YouTube clips on the page (Steven 2026-12-16: "link it to youtube").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const src = ts.transpileModule(readFileSync(new URL('../lib/youtube.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { youtubeId } = await import('data:text/javascript,' + encodeURIComponent(src));

test('YouTube links of every common form give the video id; other links do not', () => {
  for (const u of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ?t=5', 'https://www.youtube.com/shorts/dQw4w9WgXcQ', 'https://m.youtube.com/watch?v=dQw4w9WgXcQ&list=x', 'https://www.youtube.com/live/dQw4w9WgXcQ'])
    assert.equal(youtubeId(u), 'dQw4w9WgXcQ', u);
  for (const u of ['https://vimeo.com/123456', 'https://www.youtube.com/channel/UCabc', 'https://evil.example/watch?v=dQw4w9WgXcQ', 'not a link'])
    assert.equal(youtubeId(u), null, u);
});
