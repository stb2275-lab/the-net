/** How a clip link plays in the Event Gallery: the platform name, and the player address when the platform offers one. */
export type Clip = { platform: string; src: string | null; tall: boolean };

const ID = /^[A-Za-z0-9_-]+$/;

export function clipPlayer(url: string): Clip | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^(www|m|web|mobile)\./, '');
  const seg = u.pathname.split('/').filter(Boolean);
  if (host === 'youtu.be' || host === 'youtube.com') {
    const id = host === 'youtu.be' ? seg[0] : u.pathname === '/watch' ? u.searchParams.get('v') : ['shorts', 'live', 'embed'].includes(seg[0]) ? seg[1] : null;
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? { platform: 'YouTube', src: `https://www.youtube-nocookie.com/embed/${id}`, tall: seg[0] === 'shorts' } : { platform: 'YouTube', src: null, tall: false };
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = seg.find(s => /^\d+$/.test(s));
    return { platform: 'Vimeo', src: id ? `https://player.vimeo.com/video/${id}` : null, tall: false };
  }
  if (host === 'loom.com') {
    const id = seg[0] === 'share' || seg[0] === 'embed' ? seg[1] : null;
    return { platform: 'Loom', src: id && ID.test(id) ? `https://www.loom.com/embed/${id}` : null, tall: false };
  }
  if (host === 'tiktok.com') {
    const i = seg.indexOf('video'); const id = i >= 0 ? seg[i + 1] : null;
    return { platform: 'TikTok', src: id && /^\d+$/.test(id) ? `https://www.tiktok.com/embed/v2/${id}` : null, tall: true };
  }
  if (host === 'instagram.com') {
    const code = ['p', 'reel', 'reels', 'tv'].includes(seg[0]) ? seg[1] : null;
    return { platform: 'Instagram', src: code && ID.test(code) ? `https://www.instagram.com/${seg[0] === 'reels' ? 'reel' : seg[0]}/${code}/embed` : null, tall: true };
  }
  if (host === 'facebook.com' || host === 'fb.watch') {
    const video = host === 'fb.watch' || seg.includes('videos') || seg[0] === 'watch' || seg[0] === 'reel';
    return { platform: 'Facebook', src: video ? `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(url)}&show_text=false` : null, tall: seg[0] === 'reel' };
  }
  if (host === 'linkedin.com') return { platform: 'LinkedIn', src: null, tall: false };
  if (host === 'x.com' || host === 'twitter.com') return { platform: 'X', src: null, tall: false };
  return null;
}
