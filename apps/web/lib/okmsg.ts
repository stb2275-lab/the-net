// RR-164 (N-10, E-11): a success message that says what happened. A form names a message key; numbers come from the API answer.
// Only these fixed sentences can show, so a link cannot put its own words on the page.
export const OK_MSGS: Record<string, { text: string; fields: string[] }> = {
  invites: { text: 'Invites sent: {0}. Already invited or opted out: {1}.', fields: ['sent', 'alreadyInvitedOrOptedOut'] },
  campaignSaved: { text: 'Message saved.', fields: [] },
  incubatorApplied: { text: 'Your incubator application is in. The incubator team reads every one and answers here.', fields: [] },
  incubatorGraduated: { text: 'Graduated. The certificate is ready.', fields: [] },
  campaignSent: { text: 'Sent to {0} businesses, {1} people. Still to send: {2}.', fields: ['sent', 'people', 'remaining'] },
  cardAdded: { text: 'Card added. It shows on your member page.', fields: [] },
  sponsorFeedback: { text: 'Thank you. Your feedback went to your sponsor manager.', fields: [] },
  underwritingSaved: { text: 'Term recorded. The program page names this sponsor while the term runs.', fields: [] },
  underwritingWithdrawn: { text: 'Term withdrawn. The program page no longer names this sponsor.', fields: [] },
  vendorSaved: { text: 'Vendor details saved. Members see them on the Sponsors page.', fields: [] },
  officeTaskAdded: { text: 'Follow-up added.', fields: [] },
  officeNoteSaved: { text: 'Note saved.', fields: [] },
  testimonialApproved: { text: 'Approved. It now shows on the member page and the business was told.', fields: [] },
  interviewScheduled: { text: 'Interview scheduled. The member gets a notice with the time and place.', fields: [] },
  interviewRecorded: { text: 'Marked recorded. The owner can now give consent to publish.', fields: [] },
  interviewDeclined: { text: 'Request declined. The member gets a notice.', fields: [] },
  collabCompleted: { text: 'Marked done. It counts as a completed collaboration for both businesses.', fields: [] },
  membershipCanceled: { text: 'Canceled. Your membership stays active until the end of the period you paid for, then ends. You can resume before then.', fields: [] },
  membershipResumed: { text: 'Resumed. Your membership continues.', fields: [] },
  retentionSaved: { text: 'Retention setting saved.', fields: [] },
  retentionApplied: { text: 'Old records removed: {0}.', fields: ['removed'] },
  sponsorActivated: { text: 'Sponsorship activated. The business has membership through the end of the agreement, unless it already pays its own dues.', fields: [] },
  memberLinked: { text: 'Linked to the member business.', fields: [] },
  memberUnlinked: { text: 'Link removed.', fields: [] },
  wordingApproved: { text: 'Approved. THE NET can now schedule your Spotlight with this wording.', fields: [] },
  wordingWithdrawn: { text: 'Approval taken back. Your Spotlight will not run until you approve its wording again.', fields: [] },
  testimonialRejected: { text: 'Not approved. The business was told.', fields: [] },
  collabSent: { text: 'Invitation sent. Their owners and managers get a notice.', fields: [] },
  collabAccepted: { text: 'Accepted. You are now working together on this.', fields: [] },
  collabCountered: { text: 'Your changes were sent. They decide next.', fields: [] },
  meetingShared: { text: 'Sent. The host sees your note on their meeting board.', fields: [] },
  published: { text: 'Published. Members can now see it and register. Next, send invites.', fields: [] },
  submitted: { text: 'Sent to THE NET for approval. You will get a notification when it is approved.', fields: [] },
  publishedMember: { text: 'Published. Members can now see it. Next, bring in co-hosts and invite members. People who want to come contact you.', fields: [] },
  eventSavedMember: { text: 'Changes saved. They show on the event page now.', fields: [] },
  eventSaved: { text: 'Changes saved. Anyone registered is told about a new date, time or place.', fields: [] },
  checkedIn: { text: 'Checked in.', fields: [] },
  registered: { text: 'You are registered.', fields: [] },
  thanksSent: { text: 'Thank-you note sent to {0} guests who came.', fields: ['sent'] },
  surveySent: { text: 'Survey sent to {0} guests who came. Answers show here as they come in.', fields: ['sent'] },
  teachApplied: { text: 'Application sent to the education office. You will get a notification when it is reviewed.', fields: [] },
  instructorReviewed: { text: 'Decision saved and the instructor was notified.', fields: [] },
  courseSent: { text: 'Course sent to the education office for review.', fields: [] },
  surveyAnswered: { text: 'Thank you. Your answers went to the host.', fields: [] },
};
export function okText(key: string | undefined, vals: string | undefined) {
  const m = key ? OK_MSGS[key] : undefined;
  if (!m) return null;
  const v = (vals ?? '').split(',').map(x => (/^\d{1,7}$/.test(x) ? x : '0'));
  return m.text.replace(/\{(\d)\}/g, (_x, i: string) => v[Number(i)] ?? '0');
}
