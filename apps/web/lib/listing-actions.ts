// Storefront buttons keep the buyer on THE NET (Steven, 19 Dec 2026). Each one opens the question form for that item, and the request lands in
// the member's Inquiries and Bookings and CRM. The deal itself is settled between the two businesses, not through THE NET.
export const ACTION_LABEL: Record<string, string> = {
  request_quote: 'Request a quote', book_now: 'Book a time', schedule_consultation: 'Schedule a consultation', request_information: 'Ask a question',
};
export const actionLabel = (a?: string | null) => ACTION_LABEL[a ?? ''] ?? 'Ask about this';
