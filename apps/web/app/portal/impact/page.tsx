import { redirect } from 'next/navigation';
// Member-to-Member Revenue is reported in one place (Steven 2026-12-17: members just report revenue; nothing is matched or confirmed).
export default function Impact() { redirect('/portal/numbers'); }
