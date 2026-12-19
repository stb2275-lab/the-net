// Event types and status names, matching the API (apps/api/src/routes/v1/events.ts KINDS) and the website's Host an event form.
export const EVENT_KINDS = ['networking', 'grand_opening', 'ribbon_cutting', 'anniversary', 'product_launch', 'seminar', 'workshop', 'webinar', 'training', 'conference', 'trade_show', 'community',
  'member_appreciation', 'virtual_meeting', 'industry'] as const;
export const kindLabel = (t: Record<string, string>, k: string) => t[`k_${k}`] ?? k;
export const statusLabel = (t: Record<string, string>, s: string) => t[`ev_${s}`] ?? s;
export const rsvpLabel = (t: Record<string, string>, s: string) => t[`rs_${s}`] ?? s;
