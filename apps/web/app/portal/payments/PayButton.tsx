import { startCheckout } from './actions';

// A card payment button. Shown only when card payments run (Stripe test mode); otherwise the caller shows nothing.
export function PayButton({ purpose, back, label, fields }: { purpose: 'dues' | 'sponsorship' | 'event' | 'application'; back: string; label: string; fields: Record<string, string> }) {
  return (
    <form action={startCheckout} className="pay-form">
      <input type="hidden" name="purpose" value={purpose} /><input type="hidden" name="back" value={back} />
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <button className="btn btn-gold" type="submit">{label}</button>
      <span className="small muted">Stripe test mode. No real money moves.</span>
    </form>
  );
}
