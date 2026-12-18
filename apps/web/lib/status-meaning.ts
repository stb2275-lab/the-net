// One-line meaning for each status word shown in the portal (feature self-explanation audit, Part E).
export const STATUS_MEANING: Record<string, Record<string, string>> = {
  sponsor: {
    pending: 'With the network office for review.',
    agreement_sent: 'The agreement is ready to sign.',
    signed: 'Signed and waiting for office approval.',
    approved: 'Approved and active.',
    declined: 'Not accepted by the network office.',
    ended: 'The sponsorship period is over.',
  },
  payment: {
    created: 'Checkout was opened but not finished.',
    open: 'Stripe is confirming the payment.',
    paid: 'The money was received.',
    expired: 'Checkout closed without a payment.',
    failed: 'The card was not charged.',
  },
  membership: {
    approved_unpaid: 'Approved. The first dues are not paid yet.',
    active: 'Member in good standing.',
    past_due: 'Dues are late. Access continues for now.',
    grace: 'Past the paid-through date, inside the grace days.',
    suspended: 'Access is paused by the network office.',
    canceled: 'The membership was ended.',
    expired: 'The paid-through date and grace days have passed.',
  },
  application: {
    submitted: 'Waiting for the membership office.',
    under_review: 'The membership office is reviewing it.',
    approved: 'Accepted into THE NET.',
    rejected: 'Not accepted.',
    withdrawn: 'Withdrawn by the applicant.',
  },
  event: {
    draft: 'Only the host can see it.',
    pending_approval: 'Waiting for THE NET to approve it.',
    published: 'Live. Members can register.',
    suspended: 'Taken down by THE NET.',
    canceled: 'Canceled. Everyone registered was told.',
    completed: 'The event has ended.',
  },
};
export const statusMeaning = (kind: string, status: string) => STATUS_MEANING[kind]?.[status] ?? null;
