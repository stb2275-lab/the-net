import type { Strings } from './strings';

// Academy categories in the website's order (apps/web/lib/academy.ts, RR-179): fifteen business subjects plus Personal credit and five for
// educators and helping professions. Labels are crCat_<key> in strings.ts.
export const ACADEMY_CATS = ['starting', 'funding', 'credit', 'personal_credit', 'govcon', 'grants', 'sales_marketing', 'ai', 'social', 'real_estate', 'construction',
  'leadership', 'compliance', 'accounting', 'operations', 'personal_finance', 'education', 'personal_development', 'coaching', 'wellbeing'] as const;
export type AcademyCat = typeof ACADEMY_CATS[number];

/** Who teaches a course, as app.course_teacher returns it. Only credentials the office checked are sent. */
export type Teacher = {
  kind: 'network' | 'member' | 'partner'; name: string; line: string; bio?: string | null; website?: string | null; disclosure?: string | null;
  business?: { name: string; slug: string | null } | null; credentials?: { label: string; issuer: string | null; checkedAt: string }[];
};

export const catLabel = (t: Strings, k: string) => (t as unknown as Record<string, string>)[`crCat_${k}`] ?? k;

/** The website's "Taught by ... of ..." or "Presented by THE NET" line, said in the member's language from the same fields. */
export function teacherLine(t: Strings, teacher: Teacher | null | undefined, fallback: string) {
  if (!teacher) return fallback;
  if (teacher.kind === 'network') return t.crPresented;
  if (teacher.kind === 'partner') return t.crTaughtPartner.replace('{n}', teacher.name);
  if (teacher.business) return t.crTaughtOf.replace('{n}', teacher.name).replace('{b}', teacher.business.name);
  return t.crTaughtBy.replace('{n}', teacher.name);
}
