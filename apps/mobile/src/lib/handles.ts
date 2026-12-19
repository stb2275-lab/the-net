// RR-M108 (website RR-163): the four social handles a business sets so other members tag the right account.
// Same rules as the website's lib/handles.ts.
export const HANDLE_PLATFORMS: [string, string][] = [['instagram', 'Instagram'], ['facebook', 'Facebook'], ['linkedin', 'LinkedIn'], ['tiktok', 'TikTok']];
export function handleUrl(platform: string, h: string) {
  if (platform === 'instagram') return `https://www.instagram.com/${h}`;
  if (platform === 'facebook') return `https://www.facebook.com/${h}`;
  if (platform === 'linkedin') return `https://www.linkedin.com/${h.includes('/') ? h : `company/${h}`}`;
  return `https://www.tiktok.com/@${h}`;
}
/** What a member types to tag the business on each platform, in platform order. */
export function tagList(handles: Record<string, string | null | undefined> | undefined | null) {
  return HANDLE_PLATFORMS.filter(([k]) => handles?.[k]).map(([k, label]) => {
    const h = handles![k] as string;
    return { platform: k, label, handle: h, tag: k === 'linkedin' ? (h.includes('/') ? h.split('/')[1] : h) : `@${h}` };
  });
}
/** The caption a member copies or shares, with the tag line after a blank line. */
export function withTags(caption: string, handles: Record<string, string | null | undefined> | undefined | null) {
  const t = tagList(handles); return t.length ? `${caption}\n\n${t.map(x => `${x.label} ${x.tag}`).join(' · ')}` : caption;
}
