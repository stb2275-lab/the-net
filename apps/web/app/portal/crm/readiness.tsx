import { api } from '@/lib/api';

type Row = { disposition: string; reason: string; total: number };
const STATE: Record<string, string> = { ready_for_provider: 'Ready', blocked: 'Stopped', deferred: 'Waiting', not_checked: 'Not checked yet' };
const WHY: Record<string, string> = {
  provider_not_connected: 'Would go out once THE NET connects a sending service.',
  address_suppressed: 'The address bounced, complained or unsubscribed before.',
  communications_paused: 'The office has paused all messages.',
  explicit_hold: 'Held by your team or the office.',
  not_due: 'Scheduled for later.',
  contact_inactive: 'The contact was archived or merged.',
  business_not_in_standing: 'Your membership is not active.',
  contact_permission_withdrawn: 'The contact said not to send this kind of message.',
  destination_changed: 'The contact\'s address changed after the message was made.',
  sender_identity_missing: 'Add your sender name and mailing address in CRM settings.',
  recipient_inactive: 'The member account is no longer active.',
  verified_sms_consent_required: 'The member has not verified a phone and agreed to texts.',
  verified_email_required: 'The member has not verified their email address.',
  device_revoked: 'The phone that would get it was signed out.',
  marketing_permission_withdrawn: 'The member has not agreed to marketing messages.',
  recipient_review_required: 'The office has to look at who this goes to.',
  recipient_timezone_unconfirmed: 'The contact\'s time zone is not known, so a text could land at night.',
  recipient_quiet_hours: 'It is quiet hours where the person is.',
  notification_preference_changed: 'The member changed how they want this notice.',
  awaiting_worker: 'The check runs every few minutes.',
};

// V30 0050: counts of this business's waiting messages and why each group is held. Owners and managers only; nothing is sent.
export async function MessageReadiness({ bizId }: { bizId: string }) {
  const r = await api<{ externalDeliveryEnabled: boolean; counts: Row[] }>(`/v1/crm/${bizId}/marketing/delivery-readiness`);
  if (!r.ok) return null;
  const rows = r.data.counts;
  return (
    <div className="panel" data-testid="message-readiness"><h2>Waiting messages</h2>
      <p className="small muted">THE NET is not connected to an email or text sending service yet, so nothing here has gone out. This shows what would happen to each waiting message once one is connected.</p>
      {rows.length ? <table className="table"><thead><tr><th>Status</th><th>Why</th><th>Messages</th></tr></thead><tbody>
        {rows.map(x => <tr key={x.disposition + x.reason} data-testid="readiness-row"><td>{STATE[x.disposition] ?? x.disposition}</td><td>{WHY[x.reason] ?? x.reason.replace(/_/g, ' ')}</td><td>{x.total}</td></tr>)}
      </tbody></table> : <p className="small">No messages are waiting.</p>}
    </div>
  );
}
