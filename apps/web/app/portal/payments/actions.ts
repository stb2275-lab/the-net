'use server';
import { redirect } from 'next/navigation';
import { api } from '@/lib/api';

// Opens a Stripe Checkout page in test mode. The amount is set by THE NET's API from its own records; the browser sends only what is being paid for.
export async function startCheckout(form: FormData) {
  const purpose = String(form.get('purpose'));
  const back = String(form.get('back') ?? '/portal/payments');
  const safeBack = back.startsWith('/portal/') || back === '/join/pay' ? back : '/portal/payments';
  const body: Record<string, string> = { purpose };
  for (const k of ['businessId', 'planId', 'applicationId', 'registrationId']) { const v = String(form.get(k) ?? ''); if (v) body[k] = v; }
  const r = await api<{ url: string }>('/v1/payments/checkout', { method: 'POST', body, timeoutMs: 30_000 });
  if (!r.ok) redirect(`${safeBack}${safeBack.includes('?') ? '&' : '?'}err=${encodeURIComponent(r.message ?? r.error)}`);
  if (r.ok && /^https:\/\/checkout\.stripe\.com\//.test(r.data.url)) redirect(r.data.url);
  redirect(`${safeBack}${safeBack.includes('?') ? '&' : '?'}err=${encodeURIComponent('Stripe did not open a checkout. No payment was taken.')}`);
}
