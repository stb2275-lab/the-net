// RR-163 (LP-0042): the four social handles a business sets so other members tag the right account.
export const HANDLE_PLATFORMS: [string, string][] = [['instagram', 'Instagram'], ['facebook', 'Facebook'], ['linkedin', 'LinkedIn'], ['tiktok', 'TikTok']];
export function handleUrl(platform: string, h: string) {
  if (platform === 'instagram') return `https://www.instagram.com/${h}`;
  if (platform === 'facebook') return `https://www.facebook.com/${h}`;
  if (platform === 'linkedin') return `https://www.linkedin.com/${h.includes('/') ? h : `company/${h}`}`;
  return `https://www.tiktok.com/@${h}`;
}
/** What a member types to tag the business on each platform, in platform order. */
export function tagList(handles: Record<string, string> | undefined | null) {
  return HANDLE_PLATFORMS.filter(([k]) => handles?.[k]).map(([k, label]) => ({ platform: k, label, tag: k === 'linkedin' ? (handles![k].includes('/') ? handles![k].split('/')[1] : handles![k]) : `@${handles![k]}` }));
}
