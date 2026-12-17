import { GovOpps } from '@/components/GovOpps';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Grant Opportunities' };

export default function GrantOpportunities() { return <GovOpps kind="grant" />; }
