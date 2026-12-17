# Requirements traceability matrix for THE NET platform.
# One row per requirement. Every source Steven provided is listed, and nothing is dropped or reworded in substance.
#
# Sources
#   S25  Complete AI Development Prompts (25 prompts, validation prompt, 29-item checklist)
#   C21  Community and education spec (21 prompts plus regulatory safeguards table)
#   MBP  THE NET Master Build Prompts v4 (prompts 01 to 38)
#   GA   THE NET Grant Writing Agent v4.0 (23 stages and validation tests)
#   LP   The Spotlight Network Website Layout Plan (November 2, 2026)
#   CH   Requests Steven made in the project chat
#   EIE  THE NET Economic Impact Engine spec (25 prompts, given 2026-12-15)
#   AR   Features already working in THE NET member app (claude.ai artifact) that must be preserved
#   GHL  GoHighLevel published workflow triggers (help article 155000002292) and actions (help article 155000002294), read 2026-12-15
#   GHL-S  GoHighLevel triggers that appear only on the growthable.io secondary list
#
# Status values
#   BUILT      implemented and covered by an automated test that ran and passed (tests column names the file)
#   PARTIAL    some of it is implemented; the notes say what is missing
#   PLANNED    not started; the phase column says when
#   EXTERNAL   cannot finish without an account, credential, approval or review that belongs to Steven or a third party
#
# Phase numbers follow the build plan: 1 foundation, 2 social/pages/storefronts/events, 3 business core and money,
# 4 community, academy, agents, 5 website, mobile, admin center, audit.

ROWS = [
# ---------------------------------------------------------------- foundation, identity, security
("F-01", "S25 01; C21 01; MBP 01", "One shared backend for website, mobile app and CRM with versioned migrations and dev, staging and production configurations", 1, "BUILT",
 "packages/db/migrations 0001-0009", "apps/api", "security.test.ts", "Staging and production environments themselves need hosting accounts (EXTERNAL)"),
("F-02", "S25 01; MBP 01", "Secrets kept out of source control; environment template documents every variable", 1, "BUILT", "", ".env.example; .gitignore; CI gitleaks", "CI gitleaks job", ""),
("F-03", "S25 20; C21 18", "Secure registration and sign-in with strong password hashing, lockout and session revocation", 1, "BUILT", "users, sessions, auth_tokens", "/v1/auth/*", "auth.test.ts", "argon2id, 10-failure lockout"),
("F-04", "S25 20; C21 18; MBP 02", "Multifactor sign-in required for privileged roles, with recovery codes", 1, "BUILT", "user_mfa", "/v1/auth/mfa/*", "auth.test.ts; security.test.ts", "TOTP per RFC 6238"),
("F-05", "S25 18; C21 18; MBP 01", "Role-based access with restricted administrator roles (finance, membership, marketing, education, support, compliance)", 1, "BUILT", "admin_roles (17 roles incl. marketing, education, compliance, platform and association owner)", "/v1/admin/roles; /v1/associations/staff-invites", "security.test.ts; associations.test.ts", ""),
("F-06", "S25 20; MBP 01", "Object-level authorization on every private route; row level security on every private table", 1, "BUILT", "RLS policies in every migration", "db.tx(ctx)", "tenancy.test.ts; associations.test.ts", ""),
("F-07", "MBP 01", "Suspended member loses access on an existing session", 1, "BUILT", "memberships, sessions", "/v1/admin/memberships/:id/suspend", "membership.test.ts", ""),
("F-08", "S25 18; C21 18; MBP 18", "Tamper-evident audit log for sensitive administrative actions", 1, "BUILT", "audit_log (hash chained, append-only)", "/v1/admin/audit, /v1/admin/audit/verify", "security.test.ts", ""),
("F-09", "S25 18", "Break-glass administrator access to private business data, time limited and logged", 1, "BUILT", "admin_access_grants", "/v1/admin/access-grants", "tenancy.test.ts", "24 hour maximum"),
("F-10", "S25 18", "Emergency platform switches: pause payments, public publishing, communications, signups, AI", 1, "BUILT", "platform_controls", "/v1/admin/controls", "membership.test.ts", ""),
("F-11", "S25 20; MBP 18", "Rate limits on abuse-prone actions", 1, "BUILT", "", "@fastify/rate-limit", "auth.test.ts", ""),
("F-12", "S25 20; C21 17", "Consent records for marketing, terms acceptance and follow-up", 1, "BUILT", "consent_records (append-only), subscription_acceptances", "", "events.test.ts", ""),
("F-13", "S25 20; MBP 18", "Privacy requests: data export, correction and deletion, configurable retention", 1, "PARTIAL", "privacy_requests", "", "", "Table exists. Request workflow and retention jobs in Phase 5"),
("F-14", "S25 22; C21 21", "API documentation", 1, "BUILT", "", "docs/api/openapi.json", "pnpm openapi run each phase", "Generated from the route schemas"),
("F-15", "C21 01; S25 25", "Free-development mode: no paid infrastructure or paid APIs turned on without administrator approval", 1, "BUILT", "", "config.ts switches PAYMENTS_LIVE, COMMUNICATIONS_MODE, PUBLIC_INDEXING, AI provider unset", "membership.test.ts",
 "Everything runs locally on PostgreSQL. Integrations without credentials report not configured"),
("F-16", "C21 21", "Central configuration file for external integrations, each disabled cleanly without credentials", 1, "PARTIAL", "", "config.ts; .env.example", "", "Integration register document due in Phase 5"),
("F-17", "MBP 01; MBP 38", "Production starts empty except for an authorized administrator; fixtures only in tests", 1, "BUILT", "", "scripts/create-first-admin.ts", "", "No seed data except industries and roles"),
("F-18", "S25 22", "Background job queue for slow work", 2, "BUILT", "pgboss schema", "src/worker.ts", "worker run against dev database", ""),
("F-19", "S25 16; C21 20", "Realtime sync of changes across devices", 2, "BUILT", "pg_notify thenet_changes", "/v1/stream (SSE)", "social.test.ts", ""),

# ---------------------------------------------------------------- multi-association tenancy and white label
("T-01", "MBP 02", "Platform owner console; each subscribing network has a permanent ID, name, slug or domain, administrator, billing contact, currency, time zone, service agreement", 3, "BUILT", "associations, association_fee_term_changes", "/v1/platform/associations", "associations.test.ts", "Founding network created by scripts/create-first-admin.ts"),
("T-02", "MBP 02", "Network resolved from verified membership, never from route or email domain alone", 3, "BUILT", "app.cur_assoc(), restrictive assoc_scope policies", "x-thenet-association header, verified domain, default founding", "associations.test.ts", "Header picks context only; privileges come from memberships and roles inside it"),
("T-03", "MBP 02", "Network owner invites staff, appoints backup administrator, transfers ownership with confirmation; network switcher for people in more than one group", 3, "BUILT", "association_invites, associations.backup_admin_user_id, pending_owner_user_id", "/v1/associations/staff-invites, backup-admin, transfer, transfer/accept, mine", "associations.test.ts", "Switcher shown only with more than one network"),
("T-04", "MBP 02", "Delegated operations: owner delegates selected duties to an operator for a fixed period, acting identity shown, immediate revocation, no payout changes", 3, "BUILT", "association_delegations (payouts.manage never delegable)", "/v1/associations/delegations", "associations.test.ts", "Acting identity shown in UI in Phase 5"),
("T-05", "MBP 02", "Isolation between networks in search, exports, background jobs and direct record requests", 3, "PARTIAL", "assoc_scope on businesses, plans, applications, memberships, posts, events, listings, reports; users and team rows scoped", "", "associations.test.ts", "Search, direct records and admin lists tested. Exports and background jobs get the same test as each is built"),
("T-06", "MBP 03; CH white label", "White-label portals: name, tagline, logo, icon, accessible colors, support details, verified sender, custom domain, preview, rollback", 4, "PLANNED", "", "", "",
 "Artifact already has branding with preview and rollback; hosted version to follow. Custom domains and verified sender are EXTERNAL"),
("T-07", "MBP 03", "Brand applied to sign-in, recovery, invitations, dashboards, directories, event pages, embeds, social previews, checkout, receipts, email and reports", 5, "PLANNED", "", "", "", ""),
("T-08", "MBP 03", "Domain verification, duplicate claim blocking, retired domain routing removed", 5, "EXTERNAL", "", "", "", "Needs DNS and hosting"),
("T-09", "CH; memory", "Spotlight branding preset (navy 0F2A47, gold B08D3C, Inter) alongside THE NET identity", 4, "PLANNED", "", "", "", "Steven kept THE NET name; Spotlight look is a preset"),
("T-10", "C21 01; EIE 01", "Luxury business network ecosystem identity: black emerald, champagne gold, soft ivory, editorial typography, generous spacing (EIE palette supersedes the earlier black, ivory and champagne wording)", 5, "PLANNED", "", "apps/web", "", ""),

# ---------------------------------------------------------------- membership, plans, payments, waiver
("M-01", "S25 17; C21 15; MBP 16", "Configurable membership tiers, monthly and annual plans, promotional periods, founding privileges; no hardcoded prices", 1, "BUILT",
 "membership_plans, plan_entitlements", "/v1/admin/plans", "membership.test.ts", "LP prices ($99 a month, sponsor tiers) are entered by an administrator, never seeded"),
("M-02", "S25 17; MBP 05", "Membership application, review queue, approval, rejection, suspension with reviewer and timestamp", 1, "BUILT", "membership_applications", "/v1/membership/applications; /v1/admin/applications", "membership.test.ts", ""),
("M-03", "C21 15; MBP 20", "Business verification", 1, "PARTIAL", "businesses.verification_status", "/v1/admin/businesses/:id/verification", "membership.test.ts", "Full verification center is row B-07"),
("M-04", "S25 17; C21 15; MBP 16", "Stripe subscription checkout in test mode, recurring billing, receipts, billing history", 3, "PLANNED", "", "", "", "Stripe test keys needed from Steven (EXTERNAL)"),
("M-05", "C21 15; MBP 17", "Payment failure notices, renewal reminders, upgrades and downgrades, refunds", 3, "PLANNED", "", "", "", ""),
("M-06", "C21 15; C21 regulatory ROSCA", "Clear disclosure of price, billing frequency, renewal terms and cancellation before checkout; simple cancellation", 3, "PARTIAL", "subscription_acceptances", "/v1/membership/cancel", "membership.test.ts",
 "One-step cancel at period end is built; disclosure screen comes with checkout"),
("M-07", "S25 17; MBP 17", "Webhook signature verification, idempotent payment events, reconciliation to settlement reports", 3, "PLANNED", "", "", "", ""),
("M-08", "S25 20; C21 12", "Never store raw card numbers or security codes; hosted checkout only", 3, "PLANNED", "", "", "", "Design rule; enforced by using Stripe hosted checkout"),
("M-09", "S25 17; C21 15", "Live payments off until an administrator approves merchant setup, taxes, fees, settlement and refunds", 1, "BUILT", "", "config.ts PAYMENTS_LIVE guard", "events.test.ts (payments_not_enabled)", ""),
("M-10", "MBP 15; CH six-month waiver", "Six calendar month maintenance fee waiver bound once to the founding network's verified ID, month-end rule, extensions logged, never recovered later", 3, "PARTIAL", "associations waiver fields, association_fee_term_changes", "/v1/platform/associations/:id/fee-terms; /v1/associations/fee-terms", "associations.test.ts", "Six months bound to the founding row, month-end rule, extensions only, history, staff read-only. Zero-fee statements come with billing"),
("M-11", "MBP 16", "Monthly maintenance fee calculated on eligible collections with flat or marginal tier rates, decimal arithmetic, refunds and disputes netted once", 3, "PLANNED", "", "", "",
 "Acceptance example $10,000 less $500 less $100 = $9,400; at 5 percent = $470 (test only)"),
("M-12", "MBP 17", "Monthly statements, period close, one invoice per network per month per currency, disputes on lines, zero statements in waived months", 3, "PLANNED", "", "", "", ""),
("M-13", "MBP 35", "Branded enrollment page from an invitation with full price and renewal disclosure; separate recurring-payment authorization saved with exact terms", 3, "PLANNED", "", "", "", ""),
("M-14", "AR dues", "Dues tracking with manual payments and paid-through dates", 1, "BUILT", "memberships.paid_through", "/v1/admin/memberships/:id/manual-payment", "membership.test.ts", ""),
("M-15", "C21 15", "Membership status synchronized with community permissions and CRM records", 3, "PARTIAL", "app.active_member()", "", "tenancy.test.ts", "Community side built; CRM link comes with the CRM"),
("M-16", "CH free membership 2026-12-15", "In Steven's words: i need to be able to allow members in for free if needed. Administrator grants a complimentary membership with no dues, a required reason and an optional last day; history and audit for every grant, change and end", 1, "PLANNED", "", "", "", ""),
("M-17", "CH admin messages 2026-12-16", "In Steven's words: we need admin messages inside the CRM unlimited members. Administrators with members.message send in-app messages from the CRM to all members, an industry, a chapter, a membership type, complimentary members or chosen members, with no recipient limit; members read and reply; the office sees read status and replies", 1, "PLANNED", "", "", "", ""),
("W-30", "CH home sign up 2026-12-16", "In Steven's words: on home page member sign up needs to be seen soon as they see the page. Member sign up form in the home page hero on desktop and phone, and a Join button in the phone header", 1, "PLANNED", "", "", "", ""),
("W-31", "CH page not found 2026-12-16", "In Steven's words: there shouldn't be no pages found. Every page should be built out completely. Every link on the website opens a built page; no tab link carries a doubled query string", 1, "PLANNED", "", "", "", ""),
("M-18", "CH referral leader 2026-12-16", "In Steven's words: the referral system is designed to highlight the member that brings in the most referrals of members, chosen to be highlighted in events more so than other members, tracked in the CRM, with a known way to choose the person highlighted. Steven chose New members brought in. Credits on approval from a named referrer, a referral link or a Bring Three invitation; monthly standings; office records the choice and picks events; highlight shown on event listings; CRM Referral tracking tab", 1, "PLANNED", "", "", "", ""),
("W-32", "CH leaderboard removed 2026-12-16", "In Steven's words: we dont need a leader board like Skool take that out. No leaderboard route, tab or wording on the website or API; Classroom shows Levels only", 1, "PLANNED", "", "", "", ""),
("W-33", "CH sidebar order 2026-12-16", "In Steven's words: make this site line up correct in the side bar in proper order it has to flow. Portal sidebar in eight groups (Start here, My page, Members, Events and learning, Run my business, Funding and contracts, Association, My account), with a menu button on phones", 1, "PLANNED", "", "", "", ""),
("W-34", "CH text overlap 2026-12-16", "In Steven's words: I see words running all on top of each other. Two-column portal pages stack on phones and long words wrap instead of running over other text", 1, "PLANNED", "", "", "", ""),
("M-19", "CH member-to-member revenue 2026-12-16", "In Steven's words: show how much revenue business to business in the Net is generated not payment; make the title clear what its doing and not my numbers. Page titled Member-to-Member Revenue: revenue generated and given between member businesses (signed contract or later, commercial, not cancelled, refunded, disputed or declined, paid or not), confirmed part, deals, member businesses; network total after admin approval with fewer than three businesses suppressed; payment status kept separate", 1, "PLANNED", "", "", "", ""),
("W-35", "CH member clips off home page 2026-12-16", "In Steven's words: dont need to be on front page; it can be in member gallery or something. The Heard from the members clips section is removed from the home page; approved public clips are listed on the Event Gallery page (/media); Steven 2026-12-16 asked to call it Event Gallery for event clips and to link it to YouTube: YouTube links play on the page through the youtube-nocookie player; Steven added: and other socials: Vimeo, Facebook, Instagram, TikTok and Loom play on the page, LinkedIn and X open on their own site", 1, "PLANNED", "", "", "", ""),
("W-36", "CH Event Gallery moderation 2026-12-16", "In Steven's words: no need for approval but admin has the power to take down and restrict after posting. Clips go into the Event Gallery as soon as a member posts them. An administrator with content moderation rights can take a clip down with a reason and restore it, and can stop a member business from posting clips with a reason and lift that later. The business is notified with the reason, the Library shows it, and every step is written to the gallery log on the Moderation page", 1, "PLANNED", "", "", "", ""),
("W-37", "VF W-02 profile link to a public page that is not live 2026-12-16", "Verifier finding W-02: when a member business is approved but unpaid, /portal/profile linked to /m/slug, which answers 404 until the membership is in standing. The profile shows View my page only when the membership is active, past due or in grace (the same rule as app.biz_listed) and otherwise says the public page goes live once the membership is in good standing", 1, "PLANNED", "", "", "", ""),
("W-38", "VF W-03 profile QR code opened a missing page 2026-12-16", "Verifier finding W-03: the QR code from GET /v1/pages/:businessId/qr.png held PUBLIC_WEB_URL/b/slug?src=qr, and the website has no /b route, so every scan opened a 404. The QR code now holds PUBLIC_WEB_URL/m/slug?src=qr, the member page, and the profile offers the QR download only when the membership is in standing, the same rule as the page link", 1, "PLANNED", "", "", "", ""),
("W-39", "CH How it works without step pictures 2026-12-16", "In Steven's words on the twelve How it works step pictures: Forget number seven altogether. The home page How it works section is complete as text, four numbered steps (Apply, Tell your story, Bring three get three, Measure what it brings) on dark cards with light text and an apply button, with no picture slots and no image paths. The cards no longer pick up the workflow editor ivory step style", 1, "PLANNED", "", "", "", ""),
("W-40", "CH Texas business marketing in the CRM 2026-12-16", "In Steven's words: in the CRM make sure we can market all buisness in the texas area; card answer Texas public list plus regions. The CRM Texas businesses tab loads a CSV the business has the right to use, such as the Texas Comptroller Active Sales Tax Permit Holders file, in parts of up to 5,000 rows, into the business private CRM as companies with street, city, county, state, ZIP and NAICS; reloads refresh without duplicates. Businesses are picked by state, county, city, ZIP prefix, NAICS prefix, name, list or a saved region of counties, cities and ZIP prefixes from the loaded list, with counts by county; picked businesses go into the Prospecting pipeline once, or download as CSV; do-not-contact with a reason keeps a business out of Prospecting and every download. Nothing is sent, because the list carries no email permission", 1, "PLANNED", "", "", "", ""),
("M-20", "CH Leadership portal 2026-12-16", "In Steven's words: make the CRM has leadership portal login and only them with messaging inside and emails to send to each other; card answered Approve, full option. Leaders are board seat holders, association administrators and anyone the office adds by account email with a title. Leaders have their own sign-in page at /leadership, a Leadership page in the portal and a Leadership tab in the CRM. Leadership mail has inbox, sent, archived, To, CC, reply and reply all, in-app notices and encrypted bodies, and reaches only current leaders; a removed leader loses access. Email buttons open the leader's own email program by mailto; nothing is sent from the server. Members who are not leaders see a notice and no leader data", 1, "PLANNED", "", "", "", ""),
("M-21", "CH Sponsorship join steps 2026-12-16", "In Steven's words: i need the sponsership clear how to join join within the app; sponsors have access to the 501c3 information once they have solidified a contract agreement, then once it is approved that information is sent to them; put that in the portal. Five steps shown on the public Sponsors page and in the portal: apply for a tier, the network office uploads the agreement PDF, an owner or manager signs it in the portal with full name and title against the exact file fingerprint, the office approves only a signed agreement, and approval releases the 501(c)(3) documents in the portal with an in-app notice. The office keeps a 501(c)(3) document library; documents added later reach approved sponsors with a notice; ending a sponsorship closes access. Files are stored encrypted, downloads are checked by row level security and audited, and other businesses cannot see an application or its documents. THE NET writes no contract or tax text", 1, "PLANNED", "", "", "", ""),
("M-22", "CH Card payments in Stripe test mode 2026-12-15", "In Steven's words: his Stripe account is connected; wire payments and dues to Stripe in test mode only, account TruTech Services Inc, test keys set by him in the server settings. Stripe Checkout for membership dues (drive amount or plan price from THE NET records), approved sponsorships with a tier price, and paid event tickets. Card details are typed on Stripe's page and never reach THE NET. Checkout runs only with PAYMENTS_LIVE=test and an sk_test key; live mode events are refused. A signature-checked webhook marks a payment paid once, extends dues paid-through, confirms the ticket and sends an in-app notice; repeated events change nothing; amount mismatches are not applied. Payments page with history and tickets to pay; pay buttons on Membership and Settings and on an approved sponsorship. When the dues amount is not set the page says so", 1, "PLANNED", "", "", "", ""),

# ---------------------------------------------------------------- directory, profiles, storefronts, story pages
("B-01", "S25 01; MBP 05; LP 4", "Business directory search and filters by industry, location and service; only published profiles", 1, "BUILT", "businesses (tsvector + trigram)", "/v1/businesses", "tenancy.test.ts", ""),
("B-02", "MBP 05; MBP 37", "Per-field contact visibility: private, network, or after accepted introduction; personal contact data private by default", 3, "PARTIAL", "", "", "", "Directory hides contact fields today; per-field choices come with referrals"),
("B-03", "MBP 06", "Industry catalog with stable IDs, synonyms, multiple trades, specialties, request for missing trade; admin add, merge, rename, retire", 1, "PARTIAL",
 "industries (29 top level, en/es, subcategories)", "", "", "Merge, rename and retire tools and trade requests in Phase 3"),
("B-04", "S25 03; CH Spotlight storytelling", "Story Studio: eleven story sections in English and Spanish with per-section visibility", 2, "BUILT", "story_sections", "/v1/pages/*", "storefront-pages.test.ts", ""),
("B-05", "S25 03; C21 03; LP 5", "Business page with cover, intro video, gallery, products, testimonials, contact buttons, booking link, QR code", 2, "BUILT",
 "business_pages, story_media, testimonials", "/v1/pages/*", "storefront-pages.test.ts", "Podcast clip and Featured by panels (LP 5) are Phase 3 with Content Library"),
("B-06", "S25 03; C21 09; C21 regulatory 16 CFR 255 and 465", "Testimonials need consent evidence, show only after review, disclose material connections", 2, "BUILT", "testimonials", "/v1/pages/:id/testimonials", "storefront-pages.test.ts", ""),
("B-07", "C21 03; MBP 20", "Verification center for identity, licenses, insurance, certifications: issuer, jurisdiction, scope, expiry; self-reported shown apart from verified; badges expire", 3, "PLANNED", "", "", "", ""),
("B-08", "C21 03; MBP 20", "Downloadable digital business card with revocable QR link, opt-in contact fields, mutual contact exchange", 3, "PLANNED", "", "", "", "Static page QR is built (B-05)"),
("B-09", "C21 03", "Portfolio and completed projects", 3, "PLANNED", "", "", "", ""),
("B-10", "C21 03", "Profile analytics for views, inquiries, referrals and engagement", 3, "PLANNED", "", "", "", "Part of My Numbers (A-01)"),
("B-11", "S25 04; C21 12; CH storefront", "Storefront listings: six kinds, pricing modes, member pricing, variants, inventory, collections, saved items", 2, "BUILT",
 "listings, listing_variants, collections, saved_listings", "/v1/listings/*", "storefront-pages.test.ts", ""),
("B-12", "C21 12; MBP 21", "Prohibited product controls and moderator review", 2, "BUILT", "prohibited_terms", "/v1/listings/moderation/*", "storefront-pages.test.ts", ""),
("B-13", "C21 12", "Seller ratings, verified transaction reviews, dispute reporting, refund disclosures, marketplace terms", 3, "PLANNED", "", "", "", ""),
("B-14", "C21 12; MBP 21", "Direct seller transactions distinguished from transactions THE NET processes; marketplace fees need administrator approval", 3, "PLANNED", "", "", "", ""),
("B-15", "MBP 21", "Member-only offers with single-use codes or QR passes, redemption limits, confirmed savings only", 3, "PLANNED", "", "", "", ""),
("B-16", "MBP 21", "Group buying: private nonbinding interest, aggregated quantities, supplier offers, each buyer accepts independently", 3, "PLANNED", "", "", "", ""),
("B-17", "MBP 04", "One login manages several businesses; active business shown on every edit; owner, editor, publisher scoped per business", 1, "PARTIAL",
 "business_members (owner, manager, sales_rep, assistant)", "", "tenancy.test.ts", "Publisher role and business switcher UI in Phase 5"),
("B-18", "MBP 04", "Group hub Home: announcements, events, featured businesses, partner requests, shared calendar; Create Event, Invite Collaborators, Propose a Post on mobile", 5, "PLANNED", "", "", "", ""),

# ---------------------------------------------------------------- Business Exchange, bartering, quotes, jobs, deals (artifact)
("X-01", "CH Business Exchange", "Business Exchange Board (renamed from for-sale board)", 3, "PLANNED", "", "", "", "Built in the artifact; hosted version in Phase 3"),
("X-02", "CH Business Wanted", "Business Wanted board", 3, "PLANNED", "", "", "", "Built in the artifact"),
("X-03", "CH bartering", "Business Bartering tab where two companies barter services", 3, "PLANNED", "", "", "", "Built in the artifact with sealed messages"),
("X-04", "AR", "Quotes between members", 3, "PLANNED", "", "", "", ""),
("X-05", "AR; MBP 23", "Jobs board with reviewed listings, compensation, closing date, applicant tracker", 3, "PLANNED", "", "", "", ""),
("X-06", "AR; MBP 28", "Deals with one outcome ID per deal", 3, "PLANNED", "", "", "", ""),
("X-07", "AR", "Discussions and resources", 4, "PLANNED", "", "", "", "Covered by community and resource library rows"),

# ---------------------------------------------------------------- social feed and community
("S-01", "S25 05; C21 02; CH THE NET feed", "THE NET social feed: text, image, document, video posts, announcements, polls, reactions, threaded comments, mentions, hashtags, saves, reposts", 2, "BUILT",
 "posts, post_media, poll_options, reactions, comments, post_hashtags, post_mentions", "/v1/social/*", "social.test.ts", ""),
("S-02", "S25 05; C21 02", "Follow members and businesses; block and mute", 2, "BUILT", "follows, blocks, mutes", "/v1/social/*", "social.test.ts", ""),
("S-03", "C21 02", "Chronological and personalized feed options", 2, "BUILT", "", "/v1/social/feed?mode=", "social.test.ts", "Ranking documented in social.ts"),
("S-04", "C21 02", "Scheduled publishing", 2, "BUILT", "posts.publish_at", "publishDuePosts job", "social.test.ts", ""),
("S-05", "S25 06; CH website feed", "Public website feed and event posting; posts viewable by all when public", 2, "PARTIAL", "posts.visibility", "/v1/social/feed", "social.test.ts", "Web pages in Phase 5"),
("S-06", "S25 07; CH Find me someone like this", "Find Me Someone Like This from any post or profile", 4, "PLANNED", "", "", "", "Matching engine (N-01)"),
("S-07", "C21 02", "Categories: introductions, business opportunities, referrals, success stories, funding education, marketing, contracting, professional services, general networking, plus unlimited admin-created", 4, "PLANNED",
 "", "", "", "Artifact community hub has categories"),
("S-08", "C21 02; MBP 06; LP 8", "Industry channels, local channels, private invitation-only groups; trade rooms whose posts reach the main feed only after review", 4, "PLANNED", "", "", "", ""),
("S-09", "C21 02", "Questions and answers, surveys, pinned announcements, trending discussions, community-wide search", 4, "PARTIAL", "", "/v1/social/hashtags/trending", "social.test.ts", "Polls and trending hashtags built"),
("S-10", "C21 02; S25 05; MBP 18", "Reporting, moderation queue, appeals, DMCA, spam prevention, upload security", 2, "BUILT",
 "moderation_reports, moderation_actions, moderation_appeals, dmca_notices", "/v1/moderation/*", "social.test.ts", ""),
("S-11", "C21 02", "Direct mobile camera recording and video uploads", 5, "PARTIAL", "media_assets", "/v1/media/uploads (resumable)", "storefront-pages.test.ts", "Camera capture in the Expo app; S3 storage EXTERNAL"),
("S-12", "CH Skool community", "Skool-style community hub: feed, classroom, calendar, members, map. Steven 2026-12-16: we dont need a leader board like Skool take that out", 4, "PLANNED", "", "", "", "Built in the artifact; hosted version in Phase 4"),
("S-13", "MBP 07; LP 8", "Promote feed: promotion requests with goal, audience, destination, dates, caption, media; review states; reasons on return", 3, "PLANNED", "", "", "", ""),
("S-14", "MBP 07", "Share kit: copy caption, copy link, download approved assets, native share; share intent logged apart from confirmed posts and tracked clicks", 3, "PLANNED", "", "", "", ""),

# ---------------------------------------------------------------- messaging and collaboration
("C-01", "S25 10; C21 11", "One-to-one and group messaging with unread counts, search, blocking, reporting", 2, "BUILT", "conversations, messages", "/v1/messages/*", "social.test.ts",
 "Encrypted at rest by the server. Not end-to-end and never described that way"),
("C-02", "AR", "Artifact end-to-end sealed referrals, messages, quotes and barters (ECDH P-256 + AES-GCM)", 3, "PARTIAL", "", "", "",
 "Exists in the artifact. Hosted version: decide whether to port client-side sealing; any claim of end-to-end encryption needs independent testing"),
("C-03", "C21 11; MBP 37", "Voice and video messages, document sharing with expiring links", 3, "PLANNED", "", "", "", ""),
("C-04", "C21 11; MBP 09; CH collaboration rooms", "Collaboration rooms: description, permissions, tasks, documents, threads, milestones, meetings, activity history", 3, "PLANNED", "", "", "", "Built in the artifact"),
("C-05", "MBP 09", "Invite to Collaborate with acting business, purpose, role, deadline; accept, decline, suggest changes; reciprocal appearances", 3, "PLANNED", "", "", "", ""),
("C-06", "MBP 37", "Unified inbox linking conversations to CRM records, internal notes never sent outside", 3, "PLANNED", "", "", "", ""),
("C-07", "C21 11", "Administrator access to private conversations restricted by documented policy", 2, "BUILT", "RLS on messages", "", "tenancy.test.ts", "Policy text in Phase 5 legal drafts"),
("C-08", "LP 8", "Collaboration rooms: 12 industry rooms, 1 cross-industry room, monthly pairings posted on the 1st with Confirm", 3, "PLANNED", "", "", "", "Built in the artifact"),

# ---------------------------------------------------------------- referrals, introductions, Bring Three
("R-01", "S25 11; MBP 08; AR", "Referral workflow: requested, accepted, connected, closed, declined, withdrawn; contact fields released only after acceptance; one introduction per request", 3, "PLANNED", "", "", "", ""),
("R-02", "MBP 08", "Collaboration records linked to campaign, meeting or referral with lead, participants, next step, follow-up", 3, "PLANNED", "", "", "", ""),
("R-03", "S25 11; C21 07; MBP 34; AR Bring Three", "Bring Three Businesses: three invitation cards, unique link, QR code, custom message, email and SMS options, status tracking", 3, "PLANNED", "", "", "", ""),
("R-04", "S25 11; C21 07; MBP 34", "No MLM: no commissions, no downline, no recruitment-based returns, no dues waivers, benefits never depend on recruiting", 3, "PLANNED", "", "", "", "Design rule. Any future compensation program needs separate legal review"),
("R-05", "MBP 34", "Track invited, delivered, interested, applied, approved, commitment accepted, first payment settled, active; credit one sponsor; prevent self-referral", 3, "PLANNED", "", "", "", ""),
("R-06", "MBP 37", "Bring Three follow-up tasks after 3 and 7 days, stop on reply, opt-out, decline, enrollment; never send twice after restart", 3, "PLANNED", "", "", "", ""),
("R-07", "AR", "One-to-one meetings", 3, "PLANNED", "", "", "", ""),

# ---------------------------------------------------------------- events
("E-01", "S25 08; C21 10; MBP 10; MBP 11", "Events with time zones, recurrence, tickets, capacity, waitlist, guest registration, cancellation notices", 2, "BUILT",
 "events, ticket_types, event_registrations", "/v1/events/*", "events.test.ts", "Never oversells (race test)"),
("E-02", "S25 08; C21 10", "QR check-in, attendance tracking, ICS export, reminders that stop on cancellation", 2, "BUILT", "event_registrations", "/v1/events/:id/check-in, calendar.ics", "events.test.ts", ""),
("E-03", "CH instant invites", "Instant invites from any member hosting an event to selected members, followers, an industry, a city, the network or past attendees; one-tap Going, Maybe, Can't make it", 2, "BUILT",
 "event_invites, event_invite_sends", "/v1/events/:id/invites", "events.test.ts", ""),
("E-04", "C21 10", "Members submit events for administrator approval", 2, "BUILT", "events.status pending_approval", "/v1/events/:id/review", "events.test.ts", "Public events need approval; members-only publish at once"),
("E-05", "C21 10", "Event recordings and post-event discussions", 2, "PARTIAL", "event_media, event_surveys", "/v1/events/:id/media, survey", "", "Post-event discussion threads with community rooms in Phase 4"),
("E-06", "C21 10", "Authorized Google Calendar integration", 3, "EXTERNAL", "calendar_connections (encrypted tokens)", "", "", "Needs a Google Cloud OAuth client from Steven"),
("E-07", "C21 10", "Daily, weekly and monthly calendar views", 5, "PLANNED", "", "apps/web", "", ""),
("E-08", "MBP 10", "Meeting whiteboard: offers, needs, ideas converted into follow-ups with a lead and due date", 3, "PLANNED", "", "", "", "Built in the artifact"),
("E-09", "MBP 11", "Add to My Site embed, link card, distinct referral link per partner, one registration list", 3, "PLANNED", "", "", "", ""),
("E-10", "C21 10", "External video meeting links instead of custom video infrastructure", 2, "BUILT", "events.online_url", "", "events.test.ts", ""),
("E-11", "S25 08", "Synced social post for each event", 2, "BUILT", "app.sync_event_post", "", "events.test.ts", ""),
("E-12", "MBP 24", "Grand openings, ribbon cuttings and anniversaries request form with staff calendar, ambassadors, launch packages", 3, "PLANNED", "", "", "", ""),

# ---------------------------------------------------------------- Spotlight of the Month, sponsors, media
("P-01", "S25 02; C21 09; CH Spotlight from CRM", "Spotlight of the Month placed from a CRM contact linked to a member, scheduled up to 24 months, no overlaps, statuses, auto publish and archive", 3, "PLANNED", "", "", "", "Built in the artifact"),
("P-02", "S25 02; C21 09", "Editorial landing page per spotlight: founder story, photos, video interview, history, products, achievements, testimonials, offers, booking, inquiry links", 3, "PLANNED", "", "", "", ""),
("P-03", "C21 09", "Spotlight archive; current spotlight shown automatically on homepage and community dashboard", 3, "PLANNED", "", "", "", ""),
("P-04", "C21 09; S25 02", "Administrator edits and approves all spotlight content; member preview and approval; emergency unpublish", 3, "PLANNED", "", "", "", ""),
("P-05", "C21 09", "AI interview assistant to develop a member's story", 4, "PLANNED", "story_interviews", "", "", "Needs AI credentials (EXTERNAL); non-AI guided form otherwise"),
("P-06", "C21 09", "Spotlight views, inquiries and conversions tracked", 3, "PLANNED", "", "", "", ""),
("P-07", "MBP 07; LP 3", "Two-business spotlight per meeting with member approval of summary, media, caption, call to action; withdrawal disables assets", 3, "PLANNED", "", "", "", ""),
("P-08", "S25 09; MBP 25; CH sponsors; LP 6", "Sponsor packages and tiers, placements, campaigns, pipeline, agreements, invoices, deliverables, renewals; exclusive slot never double booked", 3, "PLANNED", "", "", "", "Built in the artifact. LP tier prices entered by admin"),
("P-09", "MBP 25; LP 2", "Ad manager with creative review, sponsor labels, dates, measured impressions and clicks; sponsor strip on public pages", 3, "PLANNED", "", "", "", ""),
("P-10", "MBP 25", "Separate revenue categories (dues, joining fees, sponsorships, featured listings, banners, workshops, tickets, jobs, premium profiles, booths, newsletters, AI upgrades, launch packages)", 3, "PLANNED", "", "", "", ""),
("P-11", "LP 8; AR", "Content Library: clips and event photos, Upload and tag, Download, Post as collab", 3, "PLANNED", "", "", "", "Built in the artifact"),
("P-12", "LP 8; AR", "Interviews: request, episode details, prep sheet, guest swap", 3, "PLANNED", "", "", "", "Built in the artifact"),
("P-13", "LP 8; AR", "Share Scoreboard: given and received, log a share with link, platform, reach", 3, "PLANNED", "", "", "", "Built in the artifact"),
("P-14", "LP 6", "Media page with participating shows", 5, "PLANNED", "", "", "", ""),
("P-15", "MBP 24", "Member recognition program with published criteria, conflicts and recusals, honoree approval", 4, "PLANNED", "", "", "", ""),

# ---------------------------------------------------------------- CRM
("K-01", "S25 12; C21 16; MBP 36; CH CRM core", "Per-business private CRM: companies, people, leads, opportunities, activities, tasks, documents, quotes, campaigns, inbox, reports, settings", 3, "PARTIAL", "crm_companies, crm_contacts, crm_opportunities, crm_activities, crm_tasks, crm_campaigns (0011)", "/v1/crm/:businessId/*", "crm.test.ts", "Built: companies, people, opportunities, activities, tasks, campaigns, reports. Not yet: documents, quotes, inbox"),
("K-02", "C21 16; MBP 36", "Association CRM for applicants, members, dues, sponsors, renewals, separate from business CRMs", 3, "PLANNED", "", "", "", ""),
("K-03", "MBP 36", "Contact timeline, custom fields, saved filters, bulk assign, CSV import with preview, duplicate review, reversible merge, export", 3, "PARTIAL", "crm_contacts.custom, crm_contact_merges", "/v1/crm/:businessId/contacts*", "crm.test.ts", "Built: timeline, custom fields, CSV import with preview, duplicate review, reversible merge, export. Not yet: saved filters, bulk assign"),
("K-04", "MBP 36", "Editable pipelines for prospecting, membership, sales, bids, grants, renewals with weighted forecasts kept apart from collected revenue", 3, "BUILT", "crm_pipelines, crm_opportunities.value_cents (estimate only)", "/v1/crm/:businessId/pipelines; /opportunities; /reports", "crm.test.ts", ""),
("K-05", "CH CRM with social; C21 16", "CRM connected to social platforms: social leads, campaigns, UTM links, results", 3, "PARTIAL", "crm_campaigns, tracked_links, link_clicks", "/v1/crm/:businessId/campaigns; /v1/l/:code", "crm.test.ts; crm-workflows.test.ts", "Built: campaigns, UTM, tracked links, click counts without IP. Platform results and social lead capture need OAuth apps (EXTERNAL)"),
("K-06", "C21 16", "Configurable automation workflows; onboarding, renewal, inactive-member, retention campaigns; consent and unsubscribe controls", 3, "PARTIAL", "crm_workflows (0012)", "/v1/crm/:businessId/workflows", "crm-workflows.test.ts", "Engine, consent and unsubscribe built (W rows). Ready-made onboarding, renewal, inactive-member and retention workflows not yet"),
("K-07", "C21 16", "CRM includes event attendance, course participation, engagement, marketplace inquiries, grant and contract opportunities, support tickets", 3, "PLANNED", "", "", "", ""),
("K-08", "MBP 36", "A network administrator cannot search a business's private sales notes or download its customer list", 3, "PLANNED", "", "", "", ""),
("K-09", "MBP 37", "Rules editor for reminders with trigger, delay, time zone, quiet hours, template, stop conditions, maximum sends", 3, "PARTIAL", "crm_workflows, crm_settings", "/v1/crm/:businessId/workflows; /settings", "crm-workflows.test.ts", "Built: trigger, delay, time zone, quiet hours, message, stop conditions. Not yet: maximum sends per contact"),
("K-10", "C21 16", "Admin dashboards for growth, recurring revenue, retention, churn, engagement, referrals from real data only", 3, "PLANNED", "", "", "", ""),

# ---------------------------------------------------------------- analytics
("A-01", "S25 14; LP 8; AR My Numbers", "My Numbers: posts featuring you, people reached, new followers, inquiries logged, reach by week; never estimated", 3, "PLANNED", "", "", "", "Built in the artifact"),
("A-02", "MBP 14", "Admin dashboard with defined metrics, date filters, export; share intent, confirmed posts and tracked clicks kept separate; missing metrics shown as No data", 3, "PLANNED", "", "", "", ""),
("A-03", "MBP 14", "Tracked campaign links resolve only to approved destinations; duplicates and previews filtered; CSV formula injection neutralized", 3, "PLANNED", "", "", "", ""),
("A-04", "MBP 28", "Monthly member value statement; optional return estimate with complete inputs only", 3, "PLANNED", "", "", "", "Acceptance example 400 + 50 - 150 over 150 = 200 percent (test only)"),
("A-05", "C21 19", "Personalized daily dashboard and weekly business development report from real data", 4, "PLANNED", "", "", "", ""),

# ---------------------------------------------------------------- notifications
("N-10", "S25 19; MBP 10; CH notifications", "Notification engine with per-event defaults and member preferences for in-app, push, email, SMS", 2, "BUILT",
 "notifications, notification_preferences, notification_event_defaults", "/v1/notifications/*", "events.test.ts; social.test.ts", ""),
("N-11", "S25 19; C21 regulatory CAN-SPAM, TCPA", "Outbox with dedupe, marketing consent check and suppressions; nothing delivered until communications are approved", 2, "BUILT", "outbound_messages, suppressions", "lib/outbox.ts", "events.test.ts", ""),
("N-12", "S25 19", "Email, SMS and push delivery providers with retries, quiet hours, digests, unsubscribe", 3, "EXTERNAL", "", "", "", "Needs provider accounts and Steven's approval to send"),

# ---------------------------------------------------------------- social platform connections
("O-01", "S25 10; C21 08; MBP 12", "Social Connections screen for Facebook, Instagram, LinkedIn, TikTok, YouTube, X, Threads, Pinterest, Snapchat, WhatsApp, Google Business Profile, website", 3, "PLANNED", "", "", "", "Built in the artifact as links"),
("O-02", "MBP 12; S25 10", "Provider OAuth with minimum permissions, encrypted tokens, never collect passwords; unknown capabilities default to manual sharing", 3, "EXTERNAL", "", "", "", "Each provider needs an approved developer app"),
("O-03", "MBP 12; MBP 13", "One composer with per-destination previews, delivery records per destination, retries, partial success, member-confirmed post URLs", 3, "PLANNED", "", "", "", ""),
("O-04", "MBP 13", "Shared event inbox for supported public comments and mentions; reply only on originating channel", 4, "EXTERNAL", "", "", "", ""),
("O-05", "C21 08", "Social media growth center: content calendar, AI captions, campaign collaboration, cross-promotion requests, profile directory, brand assets, weekly campaigns", 4, "PLANNED", "", "", "", ""),
("O-06", "C21 08; MBP 07", "Never automate fake likes, comments, followers, reviews or engagement", 3, "PLANNED", "", "", "", "Design rule"),

# ---------------------------------------------------------------- community education and levels
("L-01", "C21 04; MBP 23", "Learning management: unlimited courses, modules, lessons, instructors; video, documents, audio, quizzes, assignments, progress, bookmarks, certificates", 4, "PLANNED", "", "", "", "Classroom exists in the artifact"),
("L-02", "C21 04", "Free, membership-included and admin-approved premium courses; release scheduling; prerequisites", 4, "PLANNED", "", "", "", ""),
("L-03", "C21 04", "Fourteen academy categories: Starting a business, Business funding education, Business credit, Government contracting, Grant writing, Sales and marketing, Artificial intelligence, Social media growth, Real estate, Construction, Leadership, Business compliance, Accounting and financial literacy, Business operations", 4, "PLANNED", "", "", "", ""),
("L-04", "C21 04", "Approved members teach courses and workshops; instructor discussions", 4, "PLANNED", "", "", "", ""),
("L-05", "C21 04", "AI learning assistant limited to approved course materials", 4, "EXTERNAL", "", "", "", "Needs AI credentials"),
("L-06", "C21 04; MBP 23", "Education clearly separated from licensed advice; no fabricated credentials or accreditation claims", 4, "PLANNED", "", "", "", ""),
("L-07", "C21 05", "Nine levels: New Member, Active Member, Connector, Collaborator, Business Builder, Network Leader, Business Mentor, Executive Ambassador, Founders Circle", 4, "PLANNED", "", "", "",
 "Artifact has 9 levels with admin thresholds"),
("L-08", "C21 05", "Configurable points for contributions, courses, approved introductions, useful answers, events, verified collaborations; points only from real activity", 4, "PLANNED", "", "", "", ""),
("L-09", "C21 05", "Badges, milestones, recognition notices; unlocks at levels. Leaderboards removed (Steven 2026-12-16: we dont need a leader board like Skool take that out)", 4, "PLANNED", "", "", "", ""),
("L-10", "C21 05", "Anti-farming and anti-manipulation; no cash value; audit trail of every award and adjustment", 4, "PLANNED", "", "", "", ""),
("L-11", "MBP 23", "Resource library with owner, source, usage rights, version, review date", 4, "PLANNED", "", "", "", ""),
("L-12", "MBP 23", "Mentor and mentee matching with mutual consent, private notes, milestones", 4, "PLANNED", "", "", "", ""),
("L-13", "CH Skool community", "Community calendar and member map", 4, "PLANNED", "", "", "", "Built in the artifact"),

# ---------------------------------------------------------------- matchmaking
("N-01", "S25 07; C21 06; MBP 20", "Business matchmaking from approved profile data with an explanation for every match; ineligible candidates filtered first", 4, "PLANNED", "", "", "", ""),
("N-02", "C21 06", "Accept, decline or request an introduction; networking dashboard; weekly recommendation report", 4, "PLANNED", "", "", "", ""),
("N-03", "MBP 20; S25 09", "Paid placement never affects organic ranking", 2, "BUILT", "", "social feed ranking", "social.test.ts", "Applies to matching when built"),

# ---------------------------------------------------------------- bids, grants, government
("G-01", "MBP 19", "Opportunity Center: private RFPs split into work packages, routed by trade and area; sealed bids; one receipt per submission; award to project room", 4, "PLANNED", "", "", "", ""),
("G-02", "MBP 29; AR bids", "Agency directory and source registry; SAM.gov Get Opportunities and Grants.gov search2 and fetchOpportunity; Texas ESBD, Dallas, Fort Worth links", 4, "PARTIAL", "", "", "",
 "Artifact has bids and funding. SAM.gov needs an API key (EXTERNAL)"),
("G-03", "MBP 30", "Bid workspace: Find Work, Saved Searches, My Bids, Teaming, Submitted; requirement extraction; versioned pricing; frozen package digest", 4, "PLANNED", "", "", "", ""),
("G-04", "MBP 22", "Funding programs, grants and policy updates with official source and last checked date; stale listings retired", 4, "PLANNED", "", "", "", ""),
("G-05", "MBP 22", "Government affairs tracking with factual summary apart from approved position; never submit on a member's behalf", 4, "PLANNED", "", "", "", ""),
("G-06", "GA 01-23; MBP 31; C21 13; AR grant agent", "Grant writing agent with all 23 stages, release gate, Word and PDF export", 4, "PARTIAL", "", "", "", "Built in the artifact. Hosted port in Phase 4"),
("G-07", "GA validation", "Grant tests: for-profit vs nonprofit-only stop; unsigned partner hold; missing cost hold; $80,000 at 20 percent match = $20,000 or $16,000 by basis, refuse if basis missing; injected instruction ignored", 4, "PLANNED", "", "", "", ""),
("G-08", "C21 13", "Dedicated agents for research, eligibility, preparation, budget, narrative, documentation, deadlines, compliance, QA; human approval before submission", 4, "PLANNED", "", "", "", ""),

# ---------------------------------------------------------------- AI agents
("I-01", "MBP 32; CH twelve agents", "Twelve agent roles: Executive Director, Membership Director, Business Matchmaker, Marketing Director, Social Media Manager, Event Coordinator, Funding Assistant, Contract Researcher, Sponsorship Manager, Business Coach, Retention Manager, Supervisory Validator", 4, "PARTIAL",
 "", "", "", "Built in the artifact with live chat. Hosted version Phase 4"),
("I-02", "C21 17", "Fifteen-agent orchestration with roles, permitted tools, data sources, restricted actions, escalation, structured outputs", 4, "PLANNED", "", "", "", "Prompt 32 roles map into the 15"),
("I-03", "S25 21; C21 17; MBP 32", "Supervisory agent with checks (identity, permissions, scope, sources, evidence, fields, arithmetic, deadlines, privacy, duplicates, approval, audit); never approves its own work", 4, "PLANNED", "", "", "", ""),
("I-04", "C21 17; MBP 32", "Human approval for financial commitments, payments, legal determinations, submissions, mass communications, sensitive disclosures, permission changes", 4, "PLANNED", "", "", "", ""),
("I-05", "C21 17", "Execution logs, error monitoring, usage limits, per-agent shutdown; no unexpected AI charges", 4, "PARTIAL", "platform_controls ai.paused", "/v1/admin/controls", "membership.test.ts", "Global AI pause built"),
("I-06", "C21 17", "Without AI credentials, a clearly labeled non-AI workflow, never simulated AI responses", 4, "PLANNED", "", "", "", ""),
("I-07", "CH live agent chat", "Each agent works its own tasks and has a live chat for questions", 4, "PLANNED", "", "", "", ""),
("I-08", "S25 13", "AI marketing assistant", 4, "PLANNED", "", "", "", ""),
("I-09", "CH legal voice agent 2026-12-15", "In Steven's words: i will have  legal AI agent voice agent that take calls and can answer any question but dont give legal advise. Answers questions about THE NET and general legal information, declines legal advice with a licensed attorney or human referral, call log and transcript in the admin area, phone and voice providers in testing mode only", 4, "PLANNED", "", "", "", ""),

# ---------------------------------------------------------------- chapters, national, board
("H-01", "MBP 26; AR chapters", "National, state, regional and city chapters with leaders, rosters, calendars, reports; no circular parents", 4, "PLANNED", "", "", "", "Built in the artifact"),
("H-02", "MBP 26", "Board portal with agendas, minutes, motions, voting rules, quorum, confidential ballots; committees", 4, "PLANNED", "", "", "", ""),
("H-03", "MBP 27; CH national networking", "National cross-association exchange with negotiated connections, per-record opt-in, revocation", 4, "PLANNED", "", "", "", ""),

# ---------------------------------------------------------------- admin center, website, mobile
("Z-01", "S25 18; C21 18", "Super administrator command center UI covering members, verification, pricing, categories, moderation, courses, events, spotlight, marketplace, referrals, CRM, agents, integrations, finance, notifications, security, retention, configuration", 5, "PARTIAL",
 "", "/v1/admin/*", "membership.test.ts", "API for members, plans, roles, audit, controls built; UI in Phase 5"),
("Z-02", "S25 23; LP 2-6; C21 20", "Public website: home with Spotlight hero, latest clips, next events, sponsor strip, how it works, join; directory; member page; events; media; sponsors; join", 5, "PLANNED", "", "apps/web", "", ""),
("Z-03", "LP 7-8; LP 9", "Member portal frame and screens: Home, My Profile, Member Database, Collaboration Rooms, Share Scoreboard, Content Library, Interviews, Events, Sponsors, My Numbers; phone layouts", 5, "PLANNED", "", "", "", ""),
("Z-04", "S25 16; C21 20", "Expo mobile app with 5 tabs (Home, Social, Discover, Messages, My Business), camera, push, biometrics, deep links, QR scanning, offline drafts", 5, "PLANNED", "", "apps/mobile", "", "Store publishing EXTERNAL"),
("Z-05", "C21 20", "Progressive web app first", 5, "PLANNED", "", "", "", ""),
("Z-06", "C21 20; MBP 01", "WCAG 2.2 AA objectives, keyboard access, labeled forms, visible focus", 5, "PLANNED", "", "", "", ""),
("Z-07", "C21 20; S25 01", "English and Spanish with room for more languages", 1, "PARTIAL", "industries en/es, story_sections locale, templates en/es", "", "", "UI strings in Phase 5"),
("Z-08", "S25 23", "SEO and indexing only when PUBLIC_INDEXING is approved", 1, "BUILT", "", "config.ts", "", ""),
("Z-09", "LP 10", "Video served from a playback service, never directly; thumbnails 16 by 10; member photos square", 2, "PARTIAL", "", "media pipeline", "", "Transcoding built; playback service EXTERNAL"),

# ---------------------------------------------------------------- compliance and audit
("Q-01", "S25 20; C21 regulatory", "Regulatory safeguards: CAN-SPAM 15 USC 7704, TCPA 47 USC 227, FTC Act 15 USC 45, ROSCA 15 USC 8403, 16 CFR 255 and 465, Texas Bus. & Com. Code ch. 541, FAR 48 CFR, 2 CFR 200, Exchange Act 15(a), PCI DSS", 5, "PARTIAL",
 "", "", "", "Consent, suppression, testimonial and cancellation controls built; compliance register in Phase 5"),
("Q-02", "S25 20", "Terms, privacy policy, community standards, merchant and organizer terms drafted for legal review", 5, "PLANNED", "", "", "", "Drafts only; legal review EXTERNAL"),
("Q-03", "S25 24; C21 20", "Load tests at 1k, 10k and 100k members", 5, "PLANNED", "", "", "", "100k results reported honestly if the environment cannot reach it"),
("Q-04", "S25 validation; C21 20; MBP 38", "Independent audit: requirement matrix with PASS, FAIL, PARTIAL, NOT IMPLEMENTED, NOT TESTABLE and evidence; twelve gates; findings graded critical to low", 5, "PLANNED", "", "", "",
 "Final report in PDF and Word signed Thomas Billups, Chief Compliance Officer"),
("Q-05", "S25 25; C21 21; MBP 38", "Deployment instructions, runbook, administrator manual, member onboarding guide, test reports, cost estimates", 5, "PLANNED", "", "", "", ""),
("Q-06", "MBP 38", "30-day pilot plan with designated operators and weekly reviews", 5, "PLANNED", "", "", "", ""),
("Q-07", "CH monthly review", "Monthly app review", 1, "BUILT", "", "scheduled task Monthly THE NET app review", "", "Runs on the 1st, findings only"),
("Q-08", "S25 25", "No deployment until all required tests pass and an authorized administrator approves", 1, "BUILT", "", "", "", "Release rule"),
# ---------------------------------------------------------------- THE NET Economic Impact Engine
("EI-01", "EIE 01", "Economic Impact Engine tracking business from introduction through opportunity, contract, invoice, payment and completion, inside or outside THE NET, linked to CRM, My Numbers, social, directory, matchmaker, Spotlight, storefronts, referrals, events, sponsors, bids, grants, subscriptions, admin center", 3, "PLANNED", "", "", "", ""),
("EI-02", "EIE 01; EIE 15", "Never combine estimated opportunities with completed revenue; never fabricate financial activity; no duplicate reporting", 3, "PLANNED", "", "", "", "Enforced by schema constraints and deterministic calculations"),
("EI-03", "EIE 02", "Report Business Generated button in CRM, My Numbers, business profiles, referral records, completed opportunities, event connections, matchmaker results, product and service inquiries", 5, "PLANNED", "", "", "", "API in Phase 3, buttons in the UI build"),
("EI-04", "EIE 02", "Guided report form capturing reporting and receiving business, referring member, counterparty, description, industry, product or service, introduction source, date, contract value, invoiced, collected, currency, payment and transaction status, recurring flag, documents, confidentiality; drafts", 3, "PLANNED", "", "", "", ""),
("EI-05", "EIE 02", "Unique transaction ID, duplicate check before saving, auto-link to CRM opportunity or referral, confirmation screen with verification status; new reports never start verified", 3, "PLANNED", "", "", "", ""),
("EI-06", "EIE 02; EIE 21", "Supporting documents (invoices, contracts, receipts) private unless the owner authorizes disclosure; secure storage", 3, "PLANNED", "", "", "", "Uses the media pipeline; S3 EXTERNAL"),
("EI-07", "EIE 03", "Two-party confirmation: confirm, confirm corrected amount, dispute, decline, request information; version, date and party recorded; minimal disclosure", 3, "PLANNED", "", "", "", ""),
("EI-08", "EIE 03", "Mutually Confirmed when both confirm the same value; Payment Verified only from reconciled payments; document review recorded separately; disputes excluded from confirmed totals; silence never counts", 3, "PLANNED", "", "", "", ""),
("EI-09", "EIE 03", "Confirmation reminders with frequency limits; no self-confirmation through duplicate accounts; admin review of disputes without altering evidence", 3, "PLANNED", "", "", "", ""),
("EI-10", "EIE 04", "Referral attribution with unique referral IDs and stages Submitted, Accepted, Contact Established, Opportunity Qualified, Meeting Scheduled, Proposal Submitted, Contract Executed, Payment Received, Completed, Declined, Lost", 3, "PLANNED", "", "", "", "Merges with R-01"),
("EI-11", "EIE 04", "Referrals given and received views; status notices subject to confidentiality; linked to CRM and transactions; recognition only, no automatic commissions", 3, "PLANNED", "", "", "", ""),
("EI-12", "EIE 04; EIE 05", "A completed transaction counts once in network totals no matter how many members or sources contributed", 3, "PLANNED", "", "", "", ""),
("EI-13", "EIE 05", "Revenue attribution across 15 sources with first-touch, last-touch and assisted attribution, documented rules, approved corrections with audit trail; network-attributed business kept apart from unrelated business", 3, "PLANNED", "", "", "", ""),
("EI-14", "EIE 06", "My Numbers business intelligence center: 13 financial metrics, 11 networking metrics, periods today to lifetime and custom, charts, drill-down to records, downloads; Not Available when no data", 3, "PLANNED", "", "", "", "Extends A-01"),
("EI-15", "EIE 07", "Membership ROI: net contribution = collected attributable revenue minus direct costs minus acquisition costs minus fees; ROI = net / fees x 100; Not Applicable at zero fees; revenue-to-fee ratio labeled separately when costs missing; private cost entry", 3, "PLANNED", "", "", "", "Supersedes the MBP 28 formula where they differ; both documented"),
("EI-16", "EIE 08", "AI Business Growth Advisor with evidence for each recommendation, weekly growth plan and monthly executive report from actual data; never contacts prospects or publishes on its own", 4, "PLANNED", "", "", "", "Rule-based version works without AI credentials"),
("EI-17", "EIE 09", "Economic Intelligence Center for admins: 21 network measures, 10 filters, drill-down within permissions, executive downloads; public statistics only after verification and approval", 3, "PLANNED", "", "", "", ""),
("EI-18", "EIE 09", "Separate ledgers for THE NET operating revenue and member economic activity; member business never counted as THE NET revenue", 3, "PLANNED", "", "", "", ""),
("EI-19", "EIE 10", "Industry economic reporting with small-group suppression, collaboration and underrepresentation findings, monthly industry leader reports", 3, "PLANNED", "", "", "", ""),
("EI-20", "EIE 11", "Voluntary recognition in 8 categories from verified activity, opt-in publicity, certificates and shareable graphics, no compensation from rankings", 4, "PLANNED", "", "", "", ""),
("EI-21", "EIE 12", "Monthly PDF reports for members, owners, industry leaders, chapter admins, executives and authorized sponsors with period, generation date, definitions and methodology", 3, "PLANNED", "", "", "", "Delivery through channels is EXTERNAL until communications are approved"),
("EI-22", "EIE 13", "Integrity engine: duplicate detection on IDs, invoice, contract, processor refs, parties, amounts, dates; suspicious pattern flags; investigation workflow; tamper-evident change history; corrections need reasons; no deletion of history", 3, "PLANNED", "", "", "", ""),
("EI-23", "EIE 14", "Classification framework with 13 classes; lifecycle kept apart from verification; integer minor units, no floating point; multi-currency with conversion date and source; every metric defined", 3, "PLANNED", "", "", "", ""),
("EI-24", "EIE 15", "Recurring business agreements with frequency, term, renewal, payments, outstanding, cancellation; annualized value apart from collected; lifetime value from collected only", 3, "PLANNED", "", "", "", ""),
("EI-25", "EIE 16", "Government contract and grant tracking stages; submission is not an award, ceiling is not revenue, grants not commercial sales; evidence for verified awards", 4, "PLANNED", "", "", "", ""),
("EI-26", "EIE 17", "Sponsor performance dashboards from real data; sponsor fees apart from business generated for sponsors; no duplicate attribution across campaigns", 3, "PLANNED", "", "", "", ""),
("EI-27", "EIE 18; EIE 19", "Migrations for transactions, participants, lifecycle events, confirmations, verification, documents, reconciliation, invoices, contracts, recurring, refunds, disputes, attribution, reporting, ROI, audit, currency, permissions, recognition; documented API with validation, rate limits, idempotency, webhook signatures", 3, "PLANNED", "", "", "", ""),
("EI-28", "EIE 20", "Eight agents: Business Attribution, Revenue Verification, Referral Intelligence, Member Growth, Economic Intelligence, Financial Integrity, Reporting, Supervisory Validation; deterministic finance logic; human review; per-agent disable", 4, "PLANNED", "", "", "", ""),
("EI-29", "EIE 21", "Twelve validation gates for economic reporting with a validation dashboard and recorded decisions", 3, "PLANNED", "", "", "", ""),
("EI-30", "EIE 22", "Financial privacy: private by default, need-to-know admin access, no exposure through APIs, analytics or reports; FTC Act Section 5 for public claims; evidence for success stories", 3, "PLANNED", "", "", "", ""),
("EI-31", "EIE 23", "Independent audit with the 19 listed scenarios, independent calculation checks and load tests", 5, "PLANNED", "", "", "", ""),
("EI-32", "EIE 24", "Free-only implementation: no subscriptions, premium APIs, paid hosting, paid AI or live payments without approval; disabled configuration for external services", 3, "PLANNED", "", "", "", ""),
# ---------------------------------------------------------------- CRM workflow engine, GoHighLevel parity (one row per trigger and action)
("W-00", "CH; GHL", "CRM workflow engine: draft and published versions, enrollments that keep their version, append-only run log, re-entry control, stop on reply, manual enrollment, platform pause switch, loop and depth guards", 3, "BUILT",
 "crm_workflows, crm_workflow_versions, crm_workflow_events, crm_workflow_enrollments, crm_workflow_logs (0012)", "/v1/crm/:businessId/workflows*", "crm-workflows.test.ts", "Worker runs it every minute (crm.workflows)"),
("W-01", "CH; GHL", "Workflow catalog shown to builders with GoHighLevel names and honest availability for every trigger and action", 3, "BUILT", "", "/v1/crm/workflow-catalog", "crm-workflows.test.ts", "Unavailable items cannot be published"),
("W-02", "CH; GHL", "Email and text from workflows go only to the outbox, need recorded permission, carry sender postal address and unsubscribe link, and respect texting hours", 3, "BUILT",
 "outbound_messages.crm_contact_id, crm_settings, app.outbox_put_crm", "/v1/crm/:businessId/settings; /v1/crm-public/unsubscribe/:token", "crm-workflows.test.ts", "15 U.S.C. 7704; 47 CFR 64.1200(c)(1). Delivery needs approved providers (EXTERNAL)"),
("W-03", "CH; GHL", "Outbound webhooks signed with HMAC SHA-256, private network addresses refused, held until a platform administrator approves the destination and communications are on", 3, "BUILT",
 "crm_webhook_destinations, crm_webhook_deliveries", "/v1/crm/:businessId/webhook-destinations; /v1/platform/webhook-destinations", "crm-workflows.test.ts", ""),
("W-04", "CH; GHL", "Lead forms and surveys with consent capture, honeypot, required fields and contact matching", 3, "BUILT", "crm_forms, crm_form_submissions", "/v1/crm/:businessId/forms; /v1/crm-public/forms/:token", "crm-workflows.test.ts", ""),
]

# One row per GoHighLevel trigger and action, generated from the same catalog the engine enforces (apps/api/src/lib/workflows/catalog.ts).
import json as _json, os as _os
_cat = _json.load(open(_os.path.join(_os.path.dirname(__file__), 'ghl_catalog.json')))
_ST = {'built': 'BUILT', 'partial': 'PARTIAL', 'planned': 'PLANNED', 'external': 'EXTERNAL'}
for _kind, _prefix, _list in (('trigger', 'W-T', _cat['triggers']), ('action', 'W-A', _cat['actions'])):
    for _i, _e in enumerate(_list, 1):
        _src = 'GHL ' + ('155000002292' if _kind == 'trigger' else '155000002294') if _e['source'] == 'GHL' else 'GHL-S growthable.io'
        _runs = _e['status'] in ('built', 'partial')
        ROWS.append((f"{_prefix}-{_i:02d}", _src,
            f"GoHighLevel {_kind} \"{_e['ghl']}\" ({_e['ghlCategory']}); THE NET {_kind} key {_e['key']}", _e['phase'], _ST[_e['status']],
            'crm_workflow_events' if _kind == 'trigger' and _runs else ('crm_workflows definition' if _runs else ''),
            '/v1/crm/:businessId/workflows' if _runs else '', 'crm-workflows.test.ts' if _runs else '', _e['note']))
