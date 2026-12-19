export type Me = {
  user: { id: string; email: string; displayName: string; headline: string | null; locale: 'en' | 'es'; timeZone: string; emailVerified: boolean; mfaEnabled: boolean };
  session: { mfaVerified: boolean; client: 'web' | 'mobile' };
  businesses: { id: string; slug: string; name: string; role: string; verification: string; membershipStatus: string | null }[];
  adminRoles: string[];
  audience: 'administrator' | 'active_member' | 'suspended_member' | 'applicant' | 'registered_visitor';
};
export type Item = { id: string; name: string; priceCents: number | null; pricingMode: string };
export type Spotlight = { id: string; month: string; headline: string; story: string; videoUrl: string | null; coverUrl: string | null; status: string; products: Item[]; services: Item[]; business: { name: string; slug: string } };
export type EventRow = { id: string; networkEvent?: boolean; attend?: string; title: string; description: string | null; kind: string; startsAt: string; endsAt: string; timeZone: string; venueName: string | null; address: string | null;
  hasVirtualLink: boolean; virtualUrl: string | null; capacity: number | null; spotsLeft: number | null; organizerName: string; organizerSlug: string | null; status: string; cancellationPolicy: string | null; refundPolicy: string | null; canceledReason?: string | null };
export type Business = { id: string; slug: string; name: string; summary: string | null; services: string | null; offersToMembers: string | null; seeksFromMembers: string | null; website: string | null; socialLinks?: string[]; socialHandles?: Record<string, string | null>;
  city: string | null; region: string | null; serviceArea: string | null; verified: boolean };
export type Post = { id: string; kind: string; body: string; visibility: 'public' | 'members'; status: string; publishedAt: string | null; author: { id: string; name: string; headline: string | null };
  business: { id: string; name: string; slug: string | null } | null; sponsored: { label: string } | null; counts: { reactions: number; comments: number; reposts: number }; hashtags: string[];
  myReaction: string | null; saved: boolean; permalink: string; mediaAssetIds: string[]; repostOf?: string | null;
  poll?: { options: { id: string; label: string; votes: number }[]; myVote: string | null } | null;
  pinned?: { at: string; until: string | null } | null;
  question?: { answered: boolean; statusLabel: string; answers: number; answerId: string | null; answerBy: { id: string; name: string } | null; answeredAt: string | null } | null };
export type Network = { amountCents: number | null; reports: number; businesses: number; shownFrom: number; since: string | null };

/** GET /v1/agents: whether the AI provider is approved, and the assistants this member may use. */
export type AgentList = { provider: { enabled: boolean; keyConfigured: boolean; note: string | null }; agents: { key: string; name: string; role: string; enabled: boolean; adminOnly: boolean }[] };
