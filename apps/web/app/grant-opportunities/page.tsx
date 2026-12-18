import { GovOpps } from '@/components/GovOpps';
import { pageMeta } from '@/lib/seo';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta('Grant Opportunities', 'Grant opportunities posted in the industry communities, each linked to its official source.', '/grant-opportunities');

export default function GrantOpportunities() { return <GovOpps kind="grant" />; }
