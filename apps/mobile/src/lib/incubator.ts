import type { Strings } from './strings';

// Website RR-188 (Steven, 19 December 2026, 03:12 UTC): THE NET Incubator. Stage, cohort, application and volunteer status labels in the
// website's words (apps/web/lib/incubator.ts and the portal page).
export const STAGES = ['idea', 'starting', 'under_one_year', 'one_to_three_years'] as const;
const L = (t: Strings, prefix: string, k: string) => (t as unknown as Record<string, string>)[prefix + k] ?? k.replace(/_/g, ' ');
export const stageLabel = (t: Strings, s: string) => L(t, 'inSt_', s);
export const cohortStatus = (t: Strings, s: string) => L(t, 'inCo_', s);
export const appStatus = (t: Strings, s: string) => L(t, 'ipAp_', s);
export const mentorStatus = (t: Strings, s: string) => L(t, 'ipMt_', s);
export type Cohort = { id: string; name: string; description: string | null; startsOn: string; endsOn: string; capacity: number | null; attendanceRequired: number; status: string; enrolled: number; graduated: number; track: string[] };
export type Overview = { cohorts: Cohort[]; mentors: { id: string; name: string; business: string | null; expertise: string[] }[]; graduates: number };
