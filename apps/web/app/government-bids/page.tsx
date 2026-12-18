import { GovOpps } from '@/components/GovOpps';
import { pageMeta } from '@/lib/seo';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta('Government Bidding', 'Government solicitations posted in the industry communities, each linked to its official source.', '/government-bids');

export default function GovernmentBids() { return <GovOpps kind="bid" />; }
