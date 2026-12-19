// Steven, 19 December 2026 (03:12 UTC): no free memberships on sign-up. An administrator grants one for a reason: small or young business
// owners, grant funded, people who cannot afford it, and the incubator and mentorship program.
export const FREE_REASONS: [string, string][] = [
  ['small_business', 'Small business owner'],
  ['young_owner', 'Young business owner'],
  ['grant_funded', 'Paid by a grant'],
  ['cannot_afford', 'Cannot afford the dues right now'],
  ['incubator', 'In the incubator and mentorship program'],
  ['other', 'Another reason, written below'],
];
export const freeReasonLabel = (k: string | null | undefined) => FREE_REASONS.find(r => r[0] === k)?.[1] ?? 'Other';
