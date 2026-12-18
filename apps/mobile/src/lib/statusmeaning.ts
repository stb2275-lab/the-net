// Website RR-170 (audit Part E, F-26): each status tag carries a one-line meaning, in the website's words
// (apps/web/lib/status-meaning.ts). Strings are stm_<kind>_<status>; an unknown status has no line.
export type StatusKind = 'sponsor' | 'payment' | 'membership' | 'application' | 'event';
export const statusMeaning = (t: object, kind: StatusKind, status: string): string | null => (t as Record<string, string>)[`stm_${kind}_${status}`] ?? null;
