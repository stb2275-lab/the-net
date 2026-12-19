// Steven, 19 December 2026 (03:12 UTC): THE NET Incubator. Young and new business owners go through a training program taught by member
// volunteers, with a mentor, and graduate. The office can let them in for free while they train.
export const STAGES: [string, string][] = [['idea', 'I have an idea'], ['starting', 'I am starting now'], ['under_one_year', 'In business less than a year'], ['one_to_three_years', 'In business one to three years']];
export const stageLabel = (s: string) => STAGES.find(x => x[0] === s)?.[1] ?? s;
export const COHORT_STATUS: Record<string, string> = { planned: 'Coming up', open: 'Taking applications', running: 'In training now', finished: 'Finished', canceled: 'Canceled' };
export const longDate = (d: string | null | undefined) => d ? new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(d.length === 10 ? d + 'T12:00:00Z' : d)) : '';
export const when = (iso: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
