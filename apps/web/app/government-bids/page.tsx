import { GovOpps } from '@/components/GovOpps';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Government Bidding' };

export default function GovernmentBids() { return <GovOpps kind="bid" />; }
