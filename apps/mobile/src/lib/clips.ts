// The platform a clip link belongs to, read the same way as the website's Event Gallery (apps/web/lib/clips.ts). The phone opens every
// clip on its own platform, so only the name is needed. Pure, so the unit tests load it directly.
export function clipPlatform(url: string): string | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^(www|m|web|mobile)\./, '');
  if (host === 'youtu.be' || host === 'youtube.com') return 'YouTube';
  if (host === 'vimeo.com' || host === 'player.vimeo.com') return 'Vimeo';
  if (host === 'loom.com') return 'Loom';
  if (host === 'tiktok.com') return 'TikTok';
  if (host === 'instagram.com') return 'Instagram';
  if (host === 'facebook.com' || host === 'fb.watch') return 'Facebook';
  if (host === 'linkedin.com') return 'LinkedIn';
  if (host === 'x.com' || host === 'twitter.com') return 'X';
  return null;
}
