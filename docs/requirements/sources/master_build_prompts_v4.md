# THE NET  /  Master build prompts

## Prompt 01 — Build the foundation

Run prompts 01 through 38 in order in the same project. Verify each acceptance check before moving on. Treat the network as the subscribing organization and businesses as participants within it. Use sandbox payments and test accounts during development. For a Version 3 upgrade, see prompt 33. Recruitment and CRM are in prompts 34–37. Agency bids and grant writing are in prompts 29–31.

Build THE NET, a private, mobile-first web app where vetted members grow each other’s businesses and social media audiences through voluntary cross-promotion, warm introductions and follow-through after events. For the founding network, use the product name THE NET and the identity “Network. Elevate. Together.” Build and verify working screens, database operations and permissions in the repository. Use the existing project stack where available. For a new project, use a maintained full-stack web framework, PostgreSQL, managed authentication and private object storage. Document the chosen stack and startup commands.

Create separate development, staging and production configurations. Use versioned database migrations and server-side validation. Create roles for member, membership administrator, content reviewer and event organizer. Allow authorized administrators to assign roles and record changes. Require active membership and object-level authorization on every private route and action. Suspend access and revoke sessions when a membership is suspended. Keep secrets outside source control.

Create a responsive shell with Home, Directory, Promote, Referrals and Events. Include account settings and role-specific admin screens. Use the active association’s approved identity throughout. Make the app keyboard-accessible with labeled forms, visible focus, legible text and useful loading, empty and error states.

Use clearly labeled fictitious fixtures in development and automated tests only. Start production empty except for an authorized administrator. Test sponsorships in staging. Keep native apps outside the pilot. Use staging until the operator approves launch. After each phase, report implemented flows, migrations, tests run, actual results and remaining dependencies.

Acceptance check. A signed-out visitor cannot reach private content. Each role sees only its authorized controls. A suspended member loses access on an existing session.

## Prompt 02 — Network sign-in and delegated operations

Build a platform owner console and a separate branded sign-in route for each subscribing network. Give each network a permanent ID, name, approved domain or slug, administrator, billing contact, currency, time zone and service agreement. Resolve the selected network from verified membership. Never trust a route or email domain alone. Require multifactor sign-in for privileged roles and provide verified recovery.

Let the platform owner provision a network, send a single-use administrator invitation, configure fee terms, inspect service status and manage invoices. Let a network owner invite staff with individual accounts, appoint a backup administrator and transfer ownership with confirmation. Provide a network switcher only to people with access to more than one group. Preserve the active group in every job, record, file, report and social connection.

Give network staff a dashboard for applications, dues plans, member payments, renewals, overdue accounts, directory management, collaboration requests, events, publishing, notifications, reports, disputes and settings. Show today’s tasks and monthly collections. Separate membership, finance, events, publishing and administrator permissions. Restrict rate changes to the platform owner and require network acceptance before activation.

Support self-service and optional managed operations. A network owner can delegate selected duties to your operations team for a fixed period. Record the approved scope, operator, reason and actions. Display acting identity, permit immediate revocation and prohibit shared logins. Require separate permission to publish, refund or export. Keep receiving-account changes under network owner control.

Acceptance check. Provision two independent networks. An administrator for the first cannot see the second’s invoices, members or campaigns. An authorized operator can manage events until delegation expires and cannot change payout details. Verify isolation in search, exports, background jobs and direct record requests.

## Prompt 03 — White-label association portals

Give each association the option to operate under its own brand on the shared application. The platform back office enables white labeling for that association. Its designated brand administrator can then set the display name, tagline, logo, icon, accessible colors, support details, verified sender and custom domain. Keep THE NET as the founding network’s identity. Use the association’s name as the text fallback for other groups.

Apply the approved brand to sign-in, account recovery, invitations, dashboards, directories, event pages, embeds, social previews, membership checkout, receipts, email and downloadable reports wherever the application controls presentation. Preview mobile and desktop views before publishing. Keep the previous version available for rollback. Preserve the correct legal issuer and payment provider disclosures on billing documents.

Offer a unique hosted address during domain setup. Verify domain control and secure the connection before routing traffic. Block duplicate domain claims, isolate sessions and verify sender identity before sending branded email. When a domain is retired, remove routing and prevent old links from exposing another association. Never infer association ownership from a logo or display name.

Keep one codebase. Store themes, templates, sender settings and assets by association ID. Bind outgoing messages, social connections and shared event links to the originating association. Keep the platform’s billing rules, administrator controls and unrelated associations’ records outside the brand editor. White labeling grants branding rights only within the configured account.

Acceptance check. Publish two different brands in staging. Inspect password resets, checkout, event previews, embeds and receipts. Verify that each shows the correct identity. Roll back one theme and confirm that both groups retain their members, links and original fee dates.

## Prompt 04 — The group hub and business portals

Make the group’s Home the default after sign-in. Show the association’s announcements, upcoming events, featured businesses, requests for partners and a shared calendar. Put Create Event, Invite Collaborators and Propose a Post within reach on mobile. A member can submit an item to the group from any business portal.

Give the institution its own permanent organization record, page, publishing accounts and administrator roles. Display the group as publisher of approved network posts. Credit consenting hosts with linked business names and logos. Keep the original contributor and reviewer in the private audit trail. Transfer administrative duties without changing the group’s page, event links or history.

Allow one login to manage several businesses. Show the active business on every edit, invitation and publishing preview. Give each business its own storefront, team, event calendar, media library, contacts and social connections. Scope owner, editor and publisher permissions to that business. An editor may prepare a post. Only a designated publisher can authorize that business’s channels. Clear pending selections on a business switch.

Create separate organization, business, membership, role assignment and publication records. Resolve access from active memberships on the server. Share only approved fields with the group. Keep contacts, private notes and credentials inside their originating portal. Migrate existing listings with verified ownership and flag unclear ownership for review.

Acceptance check. A person who publishes for one company and edits for another can only authorize the first company’s accounts. A new group administrator inherits the calendar and approved history without gaining access to private business data.

## Prompt 05 — Invitations and business directory

Continue in the same project. Build a one-time invitation flow with a recipient email, expiration, revocation and verified sign-in. An invited person completes onboarding and submits a profile for membership review. Give membership administrators a queue for approval, rejection and suspension. Record the decision, timestamp and reviewer. Keep pending and rejected profiles out of the directory.

Build profile fields for business name, category, service description, service area, website, approved social links, what the member offers and the introductions or collaborations they seek. Let members edit their business information and decide whether individual contact fields are private, visible to the network or available after an accepted introduction. Default personal contact data to private. Members control their own listing. Include optional media with file type and size restrictions and private storage.

Create directory search and filters for category, location and services. Show published profiles only and apply visibility rules consistently in search, details, notifications and exports. From a profile, offer actions to request an introduction or propose a collaboration. Add invite, review and profile tasks to the relevant home views.

Acceptance check. Expired or redeemed invites fail. A pending profile is absent from search. A member can find an approved business by service but cannot retrieve hidden contact data through either the screen or a direct app request.

## Prompt 06 — Industry, trade and partner discovery

During business setup, ask the owner to choose a primary industry, one or more trades, specialties, services offered, service area and the kinds of partners sought. Provide searchable choices, synonyms, multiple selections and a request for a missing trade. Allow an owner to change selections without recreating the business.

Maintain a versioned catalog with stable identifiers. Let administrators add, merge, rename and retire entries while preserving existing profiles and searches. Include construction, real estate, finance, insurance, legal, health, wellness, food, hospitality, automotive, logistics, technology, marketing, media, entertainment, retail, professional services, home services, education, manufacturing, agriculture, nonprofit services, travel, events, energy and care services. Review trade coverage with the operator before launch.

For construction, include general contracting, electrical, plumbing, roofing, concrete and HVAC. For real estate, distinguish agents, property managers and developers. Let users search across industries for complementary services. Show why a proposed match fits using visible services, location and stated needs. Keep unverified qualifications labeled as self-reported.

Offer trade-specific discussion rooms inside the main network. Let members join a room, request a partner, propose a joint event and invite businesses from another trade. Route a room post to the main feed only after the author submits it and a network reviewer approves it. Keep private replies inside the room.

Acceptance check. A builder filters for local agents and lenders, selects one of each and starts a single invitation. Renaming a trade preserves the results. A private room discussion stays hidden from outsiders even when its approved event appears on the group calendar.

## Prompt 07 — Promotion requests and social sharing

Build the Promote feed with a request form for promoting an offer or event, finding a podcast guest, asking for a referral partner or proposing a joint campaign. Capture the goal, target audience, destination URL, start and end dates, caption, approved media and desired action. Track draft, submitted, changes requested, approved, published, expired and withdrawn. Require review before publication. Reviewers leave a reason when returning content. Re-review substantive changes to published content.

Build a two-business spotlight workflow for each meeting. Allow the featured business to approve its profile summary, image or video, caption options, destination and call to action. Preserve the approved revision and the member’s permission for use by the association and participating members. Capture guest or third-party media permission when relevant. Give the member a way to withdraw permission and disable future in-app access to those materials.

On published items, provide copy caption, copy link, download approved assets and native share where supported. Members choose a social channel and complete the post on their own account. Provide a fallback when native sharing is unavailable. Never request social passwords, trigger engagement actions or require members to share. Log share intent separately from member-confirmed posts. Track outbound campaign clicks only through approved destination links. Expiration and withdrawal remove the item from the active feed and disable its share assets.

Acceptance check. Approve and publish a spotlight, share it manually and confirm that the app distinguishes share intent, confirmed posting and tracked clicks. Withdraw the spotlight and verify that its assets and tracking link are disabled.

## Prompt 08 — Warm referrals and collaboration

Build a referral workflow that starts from a directory profile or a published request. Capture a concise opportunity summary, proposed participants, owner and optional follow-up date. Show only the minimum information needed to decide whether to connect. For a warm introduction involving an outside contact, keep contact details private and record permission from the people whose information would be shared before revealing it. Provide an in-app coordination option.

Implement requested, accepted, connected and closed states, plus declined and withdrawn outcomes. Require acceptance by the relevant parties before releasing approved contact fields. Restrict each record and its notes to authorized participants. Let participants mark a connection or report an outcome such as a booked call, joint project or new business. Store who reported the outcome. Support one recorded introduction per accepted request even when a user taps twice.

Build collaboration records linked to a campaign, meeting idea or referral. Capture the objective, lead, participants, next step and follow-up date. Let participants update progress and close the item. Send reminders only to the relevant users. Display next actions and outstanding responses on member home screens.

Acceptance check. A recipient can decline without exposing private details. An accepted request reveals only the expressly approved fields. An unrelated member cannot open the record. Duplicate submissions do not inflate introduction counts.

## Prompt 09 — Invite partners and share audiences

Add Invite to Collaborate on member profiles, business pages, events, directory results and campaign records. Let the sender choose an acting business, individual members or business teams, a purpose, dates, requested role and a reply deadline. Support guest appearances, interviews, livestreams, joint events, referral partnerships and reciprocal promotions.

Show each recipient the host, audience, proposed channels, expected contribution, usage period and preview before acceptance. Allow accept, decline, suggest changes, mute or report. Notify the sender of each decision. Deduplicate invitations, honor blocks and support expiry, withdrawal and departure. An individual can accept a speaking role without committing an employer’s page.

Create a private collaboration room for accepted participants. Include messages, an agenda, tasks, dates, approved media, captions, links, revision history and a preview by destination. Permit guests to submit material for the host’s platform. The host approves what appears on its own channels. For reciprocal visits, create two linked appearances with separate hosts, dates and permissions.

Add Request Network Feature to submit the agreed material for the group page, newsletter queue or social channels. Show separate status for participation, use of name and media, group review and each destination. Never treat attendance or acceptance as authorization to post. When a participant leaves, revoke room access and pause pending uses of that participant’s material until rights are checked.

Acceptance check. Two businesses agree to appear on each other’s shows. One approves a guest video and the other asks for changes. Release only the approved appearance. A third invited member who declines cannot access the room or its files.

## Prompt 10 — Meetings, whiteboards and reminders

Build the Events area for meeting details, agenda, location, RSVP, spotlight selections and organizer-managed recaps. Store event times with timezone data and display meeting times in America/Chicago by default. Give members an RSVP confirmation and change or cancellation option. Limit event editing and attendance exports to authorized organizers. Show a cancellation notice and stop obsolete reminders when an event is canceled.

Add a meeting whiteboard that captures member offers, needs and joint campaign ideas. Let the organizer convert selected ideas into follow-up records, assign a lead and set a due date. Notify the lead and track completion. Let organizers attach guest speaker links and approved recordings to a recap. Capture the scope of speaker permission before publication. Link recaps to the original event and its published spotlights.

Build in-app notifications for invitations where applicable, review decisions, published spotlights, referral responses, event changes and assigned follow-ups. Support optional email delivery through a configured provider. Respect preferences for optional notifications, avoid duplicate sends and retain retry status for failed delivery. Use minimal message content and open sensitive details only after sign-in.

Acceptance check. An organizer publishes an event, records an RSVP, assigns a whiteboard follow-up and publishes a permitted recap. A schedule change updates the reminder and a canceled event generates no further reminders.

## Prompt 11 — One event across the network

Create one event ID and permanent event page. Store the organizer, consenting co-hosts, title, description, time zone, start and end, location or viewing link, accessibility details, cover image, capacity, RSVP policy and revision. Keep private meeting links and attendee details out of public previews.

Default to members only. Let organizers choose a private room, the group calendar, participating business pages or a separately approved public event page. Require group review for network placement and each business’s approval for its own page. Block public sharing of restricted details. Offer an approved public teaser with a sign-in link for a private event.

Provide Add to My Site for each approved partner. Offer a responsive website embed, a link card and an add-to-calendar download. Render the latest approved public details from THE NET. Validate permitted embed origins and expose only public fields. Give each partner and channel a distinct referral link pointing to the same event. Use one registration list with capacity checks, duplicate protection, cancellations and an optional waitlist.

When a host changes the date, venue or availability, flag the change immediately, pause obsolete posts and request fresh approval for revised content. Update controlled pages together and notify registrants. On cancellation, show a cancellation notice at the original link, disable registration, stop reminders and queue external corrections. List posts requiring manual edits. Never promise removal of copies outside THE NET.

Acceptance check. Publish one approved workshop on the group calendar and two business websites. A guest using both links occupies one seat. A date change reaches both embeds. Cancellation stops scheduled posts and leaves a visible notice on the original event page.

## Prompt 12 — Connect social accounts and publish

Build a Social Connections screen for the group and each business. Include Facebook, Instagram, LinkedIn, TikTok, YouTube, X, Threads, Pinterest, Snapchat, WhatsApp, Google Business Profile and website links. Allow additional channels through an administrator-managed catalog. Show account identity, owner, available actions, connection health and last successful check.

For each provider and account type, verify current official documentation and approved access before enabling direct actions. Record the source URL, check date, permissions, review status, media limits, supported post types, scheduling, insights, replies and removal options. Default unknown capabilities to manual sharing. Distinguish a native event listing from a post linking to the event.

Use provider authorization with minimum permissions. Keep tokens encrypted on the server and isolated by owner. Verify callbacks, handle expiry, offer reconnect and disconnect, and cancel outstanding jobs when access ends. Never collect social passwords. Group publishers control only institution accounts. Partners retain control of their own accounts.

Create one composer with tailored previews for each destination. Show the exact account, caption, image or video, alt text, partner credits, event link and local posting time. Validate formats before approval. Offer native co-author invitations where supported. Otherwise use approved credits and links. For manual destinations provide the caption, artwork, link and a share action. Let the member record the resulting post URL.

Acceptance check. Select the group page and two partner accounts. A connected and authorized account can schedule a post. An unsupported account receives a sharing kit. An expired account requests reconnection. No destination is marked published based on opening a share window.

## Prompt 13 — Delivery, shared responses and release tests

Keep one delivery record per event or campaign revision, destination account and scheduled occurrence. Store the approving publisher, content fingerprint, time, status, provider reference and error. Recheck rights immediately before dispatch. Cancel stale jobs on edits or withdrawal. A partner declining one destination must leave other authorized posts intact.

Separate pending approval, scheduled, sending, published, manual action needed, member-confirmed, failed and canceled. Deduplicate jobs and incoming events. Honor provider retry limits. Reconcile uncertain results before resending. Display partial success and retry only failed destinations. Avoid loops by linking outbound posts and inbound activity to the original record.

Where authorized, collect supported public comments and mentions in a shared event inbox with source labels and links. Allow a publisher to reply as the selected account only on the originating channel. Otherwise open the original post. Keep private conversations inside the owning account. Never copy replies across platforms automatically or automate likes, follows or endorsements.

Show each business its own results and the group an authorized summary. Distinguish provider metrics, reported shares, link clicks, unique registrations and attendance. Explain attribution when someone visits through multiple links. Do not add platform audiences together as unique people. Display unavailable measurements as unavailable.

Acceptance check. In staging, run a joint event from invitation through registration, rescheduling and cancellation. Test simultaneous approvals, revoked access, duplicate callbacks, timeouts and a partial failure. Deliver a channel matrix with tested actions, evidence and unresolved approvals. Disable unverified direct actions and retain the manual path. Block release for unauthorized posting or exposure of restricted data.

## Prompt 14 — Measure real activity

Build a member dashboard for their own campaigns, referrals and next actions. Build an administrator dashboard with date filters and an export for authorized operators. Show completed profiles, unique members giving support, unique members receiving support, published spotlights, share intents, member-confirmed posts, tracked link clicks, accepted and completed introductions, collaborations and member-reported bookings or business outcomes. Define each metric in the interface.

For tracked clicks, use a campaign link that resolves only to the destination approved for that campaign. Capture only the minimum analytics needed, filter obvious duplicates and known previews where practicable, document the counting method and explain what click totals measure. Keep internal click counts separate from external impressions, views and follower changes. Label external metrics by source and distinguish verified provider data from member reports. Leave missing metrics blank or show “No data.”

Add date-stamped activity records with actor, record ID and source. Respect permissions and report only the detail appropriate to the viewer. Provide aggregated pilot reporting without exposing private referral notes or contact data. Protect CSV downloads and neutralize values that spreadsheet software could interpret as formulas.

Acceptance check. Given a test campaign with a share intent, a member-confirmed post, tracked clicks and a self-reported booking, each appears in the right metric. Withdrawn or declined requests do not count as completed introductions. Repeated events do not duplicate a unique member count.

## Prompt 15 — Maintenance fee waivers

Grant the founding network six calendar months of waived platform maintenance fees. Bind this grant once to its verified association ID. Never apply it through name matching, signup order or a global default. For every other association, require the platform back office to select no waiver, a number of calendar months or a specific first billable date before activation.

Proposed timing rule. Start on the agreed production activation date in the association’s billing time zone. Add the approved months to the original date, using the last day when the target month lacks that day. The first billable date begins at local midnight. For example, a January 15 activation with six months waived makes July 15 the first billable day. Testing and onboarding do not consume the waiver.

Show the back office each association’s activation, waiver, first billable date, rate status and projected billing start. Let authorized staff extend the waiver with a recorded reason. Protect the initial six months. Log previous and new terms, actor and timestamp. Notify the association of changes and upcoming expiration. Association administrators can view terms but cannot edit them. Rebranding, reactivation and ownership changes never reset the clock.

Keep membership payments and all contracted features active during the waiver. Record receipts for reporting. Charge zero maintenance, including any minimum. Never defer, accrue or recover waived fees later. Exclude waived receipts and their subsequent adjustments from the paid fee basis. If paid terms remain unapproved at expiry, hold billing and alert the back office. Start only prospectively under accepted terms.

Acceptance check. Simulate six free months, a shorter waiver, no waiver and an extension. For a July 15 start, exclude a July 14 settlement and include a July 15 settlement. Refund the earlier payment in August and verify no impact on August maintenance. Reject a waiver change by association staff.

## Prompt 16 — Member collections and maintenance fees

Build membership plans, checkout, receipts, renewal notices, payment history, cancellations and a reconciliation queue. The proposed arrangement directs member payments to the network’s own payment account. The platform operator invoices the association monthly for maintenance after its waiver ends. Keep the network’s membership charges separate from its platform invoice. Use hosted payment entry and retain only provider references and necessary billing metadata.

Proposed fee basis for approval

For billable dates only, count settled membership dues and approved joining fees once, by settlement date in the network’s billing time zone. Exclude unpaid invoices, pending or failed payments, taxes, donations, sponsorships, event tickets and sales between businesses by default. Record processor fees separately. Apply refunds and lost disputes against eligible collections once. Track pending disputes separately and reverse deductions when funds are restored.

Calculate the monthly maintenance fee as eligible collections multiplied by the agreed rate. Support a flat percentage or marginal tiers that apply only to the amount within each band. Carry negative eligible balances forward. Apply no minimum or cap unless expressly agreed. Use exact decimal arithmetic and round the final fee to the currency’s minor unit. Keep currencies separate.

Store signed terms, eligible categories, tier boundaries, billing dates, due terms, effective month and acceptance history. Show a fee preview before acceptance. Reject overlapping tiers, unapproved rates and retroactive edits. Require accepted service terms for activation. Allow a waived launch with pricing pending. An authorized rate change applies prospectively.

Acceptance check. In a fully billable test month, $10,000 of settled dues less $500 refunded and $100 in lost disputes produces $9,400 of eligible receipts. A hypothetical 5 percent rate yields $470. Event sales and pending payments add nothing. Never load this example as a production price.

## Prompt 17 — Statements and billing controls

Record each payment event against its network, member, plan, provider transaction and settlement. Verify provider notifications and deduplicate deliveries. Retain an append-only history of adjustments linked to the original collection. Handle partial refunds and late events. Reconcile payments to the provider’s settlement report, distinguishing processing charges from eligible receipts. Route differences to finance review before closing the month.

Give the network and platform owner matching views of the month, current fee basis, rate calculation, credits and amount due. Provide the network a downloadable statement and restricted transaction detail. Limit platform staff to necessary billing references. Show outstanding invoices and payment status separately from the network’s own member delinquencies.

At close, freeze the period. Show waived receipts separately. Issue a zero balance statement for waived months without collection attempts. For a positive amount due, issue one maintenance invoice per network, month and currency. Include agreement version, eligible categories, gross collections, deductions, prior credits, rate bands, amount due and due date. Permit invoice payment through a hosted link. Enable automatic collection only under separate recorded authorization. Never deduct a second fee from the same member payment.

Allow the network to dispute a line, upload supporting records and track resolution. Pause collection of contested amounts. Preserve closed statements and issue linked credits or debits for approved corrections. Send payment reminders according to accepted terms. Require operator review before restricting service. Provide a final reconciliation, export and account disconnection process on termination.

Acceptance check. Repeat a month-end job and verify one invoice. Test zero receipts, a refund exceeding current receipts, a tier boundary, a duplicate notification, a late dispute reversal and failed invoice payment. Verify that a payment retry cannot charge a paid invoice again. Keep live billing disabled until reconciliation, permissions, terms and payment configuration pass review.

## Prompt 18 — Moderation, access and operations

Build reporting actions on profiles and published content. Route spam, misleading endorsements, fake engagement and permission complaints into a reviewer queue. Support resolution, removal and escalation with documented reasons. Record moderation, approvals, suspensions, role changes and privileged exports in an audit log visible only to authorized administrators. Support removal of published content and future download access when permission is revoked.

Enforce access checks on database queries, downloads and exports. Use restricted signed asset links with short lifetimes and prevent new links after removal. Treat uploaded files and outbound URLs as untrusted. Validate uploads, disallow executable content, rate-limit abuse-prone actions and keep private data out of application logs. Provide administrators with configurable retention and processes for data export, correction and deletion. Document backup, restoration, account recovery and operator handoff.

Build a staging release checklist. Confirm the designated operator, domain, hosting account, branded assets, data controller, email sender, support contact, costs and maintenance responsibility before production release. Leave software and brand ownership terms for leadership approval. Configure functional reporting and backups in staging. Require human approval for production deployment, paid services and member invitations.

Acceptance check. A reviewer removes a reported item and the member feed and download path stop serving it. Unauthorized access to private material is denied. A verified backup restore succeeds in staging. The authorized operator can export member records without private secrets.

## Prompt 19 — Business opportunities, bids and proposals

Build an Opportunity Center with separate views for private requests for proposals, public solicitations and partner searches. Let a buyer divide one project into work packages. Capture scope, service area, qualifications, submission method, attachments, deadline with time zone and optional budget. Route each package to members who selected the relevant trade and service area. Let them save searches or mute alerts.

For public bids, store the issuing agency, solicitation number, official link, last check, addenda and closing date. Send bidders to the official submission destination. Mark a saved opportunity or outbound click accurately. Never imply a government bid was filed from THE NET. Flag changed terms and alert subscribers.

For private bids, allow questions, shared clarifications, revised submissions, withdrawals and timestamped receipts. Restrict proposals to the submitting business and designated evaluators. Enforce sealed opening when selected. Freeze late submissions and preserve revision history. Compare price, scope, exclusions and schedule side by side. Require buyer approval to record an award and invite the selected vendor into a private project room.

Acceptance check. A builder requests electrical, roofing and concrete quotes. Each trade sees the relevant scope. Competing bidders cannot read each other’s prices. A revised deadline updates alerts. Two attempts to submit the same proposal yield one receipt. A public opportunity opens the issuer’s current instructions.

## Prompt 20 — Business credentials, cards and matching

Add a verification center for company identity, licenses, insurance and certifications. Store issuer, jurisdiction, scope, check date, expiry and reviewer evidence privately. Display only approved status and scope. Distinguish self-reported, under review, verified, expired and disputed records. Give owners a correction process. Expire badges automatically and recheck required credentials before recommending a vendor for restricted work.

Give each business a digital card with a revocable QR link, opt-in contact fields, services and introduction request. Preview public and member views. Resolve the QR code against current permissions on every scan. Let both parties approve a contact exchange. Save approved contacts with their originating meeting and a reminder.

Build the AI Business Matchmaker using structured services, explicit needs, geography, availability and credentials. Filter ineligible candidates before ranking. Explain each match using visible profile fields and identify missing evidence. Offer a mutual introduction and bookable one-on-one meeting. Let members dismiss a suggestion or adjust preferences. Keep paid placement outside organic ranking.

Acceptance check. Scan a card as a guest and a member. Neither sees hidden fields. Revoking the link disables both views. Expiring a required license removes a supplier from eligible suggestions. An unverified claim cannot create a verified badge. A paid advertiser receives no automatic ranking advantage.

## Prompt 21 — Marketplace, discounts and group buying

Create searchable listings for goods and services. Include seller, offer terms, price or quote request, service limits, stock, availability and end date. Support inquiry, private quote, seller response and completion confirmation. Default to direct settlement between buyer and seller. Separate member sales from association receipts.

Add member-only offers with eligible plans, redemption limits, exclusions and expiration. Generate single-use codes or QR passes. Validate membership and remaining uses at redemption. Store the actual savings confirmed by the seller and reverse savings on canceled transactions. Never count a coupon view as money saved.

Let an association collect private, nonbinding purchasing interest for supplies or services. Publish aggregated quantities, invite supplier offers and compare delivery terms and volume thresholds. Require each buyer to accept the final offer independently. Keep other buyers’ individual quantities and supplier proposals private. If the threshold fails, expire the offer or obtain fresh acceptance of changed terms.

Acceptance check. Two scans of one single-use code produce one redemption. An expired membership blocks a new claim. A group order below its minimum generates no charge. A member sale never appears as platform maintenance revenue.

## Prompt 22 — Funding, grants and government affairs

Build separate search tabs for funding programs, grants and policy updates. Capture issuer, official source, geographic area, eligibility criteria, application window, funding type, amount where published and date last checked. Require a reviewer to verify changing information before publication. Retire stale or broken listings from active recommendations.

Let businesses save programs, compare stated criteria with their profiles and see unmet or unknown requirements. Create a private application checklist with responsible person, due dates, reminders and links to the issuer. Distinguish preparation, applicant-reported submission and documented outcome. Require separate consent for introductions to funding providers. Never promise approval or share financial records through the directory.

For government affairs, record jurisdiction, bill or ordinance identifier, current stage, official text, meeting date and public comment deadline. Separate the factual summary from the association’s approved position. Route proposed positions to designated leadership and preserve revisions. Let members subscribe by issue and location. Never submit a statement on a member’s behalf automatically.

Acceptance check. A closed grant leaves active results. An unsupported eligibility claim becomes unknown. A proposed measure cannot display as enacted. An unapproved association position stays private. A member can unsubscribe without losing access to the resource center.

## Prompt 23 — Employment, education and mentorship

Build an employment center with reviewed job listings, compensation details when supplied, location, schedule, closing date and application link. Let employers select member-only or approved public visibility. Give applicants saved searches and a private application tracker. Remove closed postings from active search and keep applicant information out of marketing audiences.

Build a business education academy for live classes, webinars and recorded courses. Support enrollment limits, attendance, progress, quizzes and completion records. Link sessions to the shared calendar. Label a platform completion certificate accurately and make no professional accreditation claims without documented approval.

Create a searchable resource library for templates, guides, recordings and checklists. Store owner, source, usage rights, version, audience and review date. Retire obsolete copies. Connect materials to relevant classes and business opportunities.

Match mentors and mentees by goals, expertise and available time. Require mutual consent, allow reassignment and keep session notes private. Track agreed milestones and next meetings. Give program coordinators completion statistics without private conversations.

Acceptance check. Close a job, replace a template, complete a course and end a mentor relationship. Verify access through direct links as well as search. Confirm the former mentor cannot open new notes and the completion record remains available to the learner.

## Prompt 24 — Grand openings and member recognition

Give a business owner a request form for a ribbon cutting, grand opening, groundbreaking or anniversary. Capture preferred dates, location, accessibility, speakers, photography permissions and promotional goals. Show staff an availability calendar, ambassador assignments, equipment checklist and budget approval. Confirm the date before publication.

Generate a branded event page, invitation, media brief, partner sharing kit and follow-up message from approved details. Reuse the event and social controls in prompts 10 through 13. Allow launch packages with agreed deliverables and proof of fulfillment. Route photos, guest quotes and recap videos through permission checks before reuse.

Create a recognition program for introductions, mentoring, volunteer service and collaborations. Publish criteria before nominations open. Record evidence, eligibility, conflicts, recusals and final reviewer decisions. Let honorees approve how they appear. Rotate spotlights and prevent paid ads or repeated self-referrals from determining recognition.

Acceptance check. A launch moves to a new date without duplicate events. A guest who declines photo use is excluded from approved promotional media. A reviewer with a declared conflict cannot decide the award. An honoree who declines publicity stays off the public page.

## Prompt 25 — Sponsorships, advertising and revenue

Create sponsor packages for events, vendor booths, newsletters, business launches and annual partnerships. Track sponsor contact, proposal, agreement, reserved inventory, price, invoice, paid status, deliverables, proof of delivery and renewal. Expire provisional holds and block double booking of exclusive placements.

Build an ad manager for banners, featured profiles and sponsored content. Require creative review, visible sponsor labels, placement dates and audience limits. Provide a delivery report with measured impressions and clicks where available. Keep member lists private. Offer a replacement placement or approved credit for undelivered commitments.

Provide separate revenue categories for dues, joining fees, sponsorships, featured listings, banners, workshops, conference tickets, jobs, premium profiles, booths, sponsored newsletters, AI upgrades and launch packages. Store price, currency, quantity, discount, refund and associated entitlement. Prevent double counting a booth included in a sponsor package.

Let the platform back office configure maintenance eligibility per category and association under accepted terms. Additional categories start excluded. Apply changes prospectively using the settlement date. Apply the waiver in prompt 15 before any maintenance calculation. Keep the association’s customer charges separate from its maintenance invoice.

Acceptance check. Two sponsors request one exclusive slot. Only one receives confirmation. Sell a ticket during the founding waiver and verify zero maintenance. After expiry, an excluded sponsor sale remains excluded. A later agreement cannot reclassify that sale.

## Prompt 26 — Board, committees and chapter management

Model national, state, regional and city chapters under an association. Allow different geographic structures. Assign chapter leaders, budgets, member rosters, calendars and reports. Prevent circular parent links. Count a person enrolled in two chapters once in the association total and once in each chapter. Restrict parent reports to permitted data.

Create a private board portal for agendas, packets, minutes, motions and resolutions. Record the association’s approved voting rules, eligible voter snapshot, quorum, recusals, opening and closing times and voting method. Block binding decisions if the governing rules are missing. Support confidential ballots with separate participation records and no voter-to-choice link in reports. Require authorized certification of results.

Let committees manage a charter, chair, term, budget requests, assignments and progress reports. Submit recommendations to the board with attachments and track the resulting decision. Expire access at term end. Preserve approved records under the association’s retention settings.

Acceptance check. A city leader cannot open a sibling chapter’s private roster. A committee member cannot read board packets without permission. Duplicate voting fails. A meeting below quorum records an unresolved motion. An outgoing officer loses access while approved minutes remain intact.

## Prompt 27 — National cross-association exchange

Keep each association private by default. Let two authorized administrators negotiate a connection covering allowed content, audience, geography, moderation, expiration and revocation. Activate it only after both accept the same version. A relationship between two groups never extends automatically to a third.

Let the original author opt in per opportunity, referral request, event or campaign. Show exactly which fields will travel. Share a limited approved view using the original record ID. Require receiving-group review before local publication. Exclude private proposals, membership rosters, billing data, credentials and internal notes. Use consent-based introductions for replies.

Allow a partner association to co-host an event and publish its own approved posts. Credit the original host, preserve a single RSVP capacity and identify the referring association. Route edits and withdrawals to every participating group. Disable shared views and queued posts on revocation and flag any external copies requiring manual follow-up.

Acceptance check. In staging, connect Dallas and Atlanta groups while keeping a third group isolated. Share a workshop and contractor request. Verify a private bid stays private. Revoke the connection and test cached links, search, embeds, exports and pending jobs. Preserve each group’s own private records.

## Prompt 28 — Member value and renewal reports

Extend prompt 14 with a monthly statement per business. Show dues paid, referrals received, one-on-one meetings, quotes submitted, work awarded, collected sales, redeemed savings, event participation and approved social promotion. Let members open each total to see supporting records and correct attribution.

Assign one outcome ID to each deal, even if several introductions or campaigns contributed. Keep proposals, contract value and collected revenue separate. Distinguish platform observations, member reports and documented amounts. Exclude duplicate records and refunded sales. Show unknown values as unavailable. Keep customer names and deal values private unless the business expressly shares them.

For an optional return estimate, use attributable gross profit plus confirmed savings less membership and participation costs, divided by those costs. Express the result as a percentage. Require complete inputs for the same period and a positive denominator. Never substitute sales for profit. Label the result as an estimate based on supplied attribution.

Give administrators aggregate renewals, participation, first introductions, unresolved requests and inactive members by chapter. Create a follow-up queue for members who received no introduction. Let staff offer a meeting and record the outcome. Do not share individual profit data with sponsors.

Acceptance check. Two referrals for one sale count once. A test business with $400 attributable gross profit, $50 savings and $150 costs sees an estimated 200 percent return. Missing profit or zero costs suppresses the percentage. No test figures enter production.

## Prompt 29 — Agency directory and bid discovery

Add Bids and Grants to the signed-in business portal. Start with U.S. federal, Texas, Dallas and Fort Worth sources. Make the directory extensible to every state, county, municipality, tribal government, school district, university, airport, transit authority, housing authority, utility, hospital, nonprofit and private buyer. Include construction plan rooms, subcontracting, supplier registration and invitation-only systems where authorized.

Create a source registry with official domain, coverage, geographic scope, terms, access method, authentication, refresh policy, last successful retrieval and capabilities. Label each source as live search, approved import, link only, temporarily unavailable or pending verification. Show coverage gaps. Allow a member to request a source or upload a notice with its origin. Never imply universal access.

Implement the SAM.gov Get Opportunities public API for discovery and Grants.gov search2 and fetchOpportunity for grants. Use documented authentication, paging, rate limits, backoff and change detection. Start Texas ESBD, Dallas and Fort Worth as verified links to official purchasing pages. Follow the issuing notice for submission. Do not bypass paid access or agency sign-in.

Index RFI, sources sought, prequalification, RFQ for quotes or qualifications, IFB, ITB, RFP, design-build, framework contracts, task orders, reverse auctions, concessions, surplus sales and private subcontracts. Distinguish vendor sales, buyer auctions, research notices and grants. Route restricted competitions only to eligible invitees. Never autonomously bid in an auction.

Acceptance check. Simulate duplicate notices, amendment, cancellation, an inaccessible portal and an empty successful search. Display each accurately. Never turn a failed refresh into a claim of zero opportunities.

## Prompt 30 — Bid workspace and submission receipts

Add Find Work, Saved Searches, My Bids, Teaming and Submitted to each business portal. Match industry, trade, region, NAICS, PSC, NIGP and buyer-specific codes where supplied. Preserve code system and version. Offer daily digests, deadline alerts and immediate notice of material amendments. Allow manual code correction and keyword searches across all sectors.

On Start Bid, capture the source document and revision. Extract registration, qualifications, insurance, bonding, site visits, questions deadline, response instructions, evaluation weights, required forms and attachments with page references. Show a bid or pass decision with missing items. Assign owners and track dependencies. Allow an approved team to invite subcontractors to specific packages without exposing competing proposals.

Build versioned technical and pricing responses. Validate units, quantities, extensions, alternates, taxes, discounts, delivery schedules and totals. Keep confidential cost sheets out of the buyer package. Validate file names, signatures, addenda acknowledgments and deadline in the issuer’s time zone. Freeze the approved package and record its digest.

Offer Submit Here for authorized internal buyers. For agencies, enable direct transmission only after documented integration approval, testing and explicit signer confirmation for that exact package. Otherwise provide a download, submission checklist and official portal link. Record tracking number, timestamp and receipt. Separate prepared, transferred, submitted, validated, rejected, withdrawn and awarded. Reconcile unknown status before retry.

Acceptance check. Changing a price invalidates approval. Opening a portal leaves the bid unsubmitted. A duplicate click produces one transmission. A new addendum blocks stale exports. A lost connection produces an unknown status and a reconciliation task.

## Prompt 31 — Grant writing AI for every industry

Build Find Grants, Eligibility, Evidence, Write, Budget, Review and Submission inside each business portal. Load the accompanying Claude Code grant workflow into the application through a versioned prompt registry. Provide a model-independent interface and explicit approval for transmitting sensitive material. Separate the developer’s coding environment from the application’s runtime model.

Use the same flexible industry catalog as the business directory. Include private foundations, corporate giving and local programs through approved sources or uploaded notices. Verify the eligible applicant type independently of industry. Never infer that a for-profit company, individual or association qualifies from its trade alone. Show the source passage for each determination.

Give every opportunity a private project folder. Store the solicitation, amendments, rubric, applicant evidence, budget, collaborators, comments and revision history. Provide section-by-section generation, side-by-side source review, tracked edits, targeted regeneration and owner approval. Preserve manually locked text. Flag outdated sections when sources change.

Export the reviewed narrative, budget, justification, required attachment index and separate internal issues report. Use the issuer’s required format. Send applicants to the official submission system unless a tested authorized integration exists. Grants.gov applicant system-to-system work requires its own onboarding and testing. Keep grant signing and submission outside the writing agent.

Acceptance check. Run the same workflow for a contractor, a nonprofit and a newly added trade. An entity restriction stops an ineligible application. Missing cost evidence blocks release. A changed funding ceiling invalidates the affected budget and prior approvals.

## Prompt 32 — Twelve AI agents and oversight

Implement twelve separately permissioned roles with a common task log. Each task records association, business, requesting user, approved inputs, prompt version, proposed action, evidence, status, reviewer and outcome. Restrict retrieval to the caller’s authorized records. Allow the operator to disable an agent or integration without stopping the portal.

The Executive Director prepares a weekly operations brief. The Membership Director drafts onboarding and renewal tasks. The Business Matchmaker recommends complementary partners. The Marketing Director drafts campaign plans. The Social Media Manager prepares channel-specific copy. The Event Coordinator checks calendars, capacity and follow-ups.

The Funding Assistant runs the grant writing workflow and compares programs. The Contract Researcher monitors bids and amendments. The Sponsorship Manager tracks commitments and drafts proposals. The Business Coach suggests relevant training. The Retention Manager flags unresolved member needs. The Supervisory Validator independently checks proposed outputs and routes exceptions to people.

Check identity, permissions, association scope, current sources, evidence, required fields, arithmetic, deadlines, privacy, duplicate actions, approval status and audit history. Block unsupported claims. Require human approval for outgoing communications, publishing, financial actions, submissions and changes to rights. Never give the validator authority to approve its own work.

Acceptance check. Test each role with allowed and forbidden requests. Reject instructions embedded in uploaded notices that attempt to change permissions. Disable an agent during a pending task and verify that no delayed external action occurs.

## Prompt 33 — Rollout and official integration references

For existing Version 3 projects, preserve the first 18 modules and data. Compare their permissions and billing behavior against this edition. Apply prompts 19 through 37 as additive migrations, then run prompt 38. For a new project start at prompt 01. Use feature settings by association, with a rollback path for every new module.

Pilot the bid desk, matching, grant drafts and member value reports first. Test sponsorship inventory and the exchange in staging before offering them to additional associations. Activate each direct connection only after authentication, supported actions, error handling and receipts have been demonstrated. Publish a coverage report with the handoff.

Federal contracting discovery
https://open.gsa.gov/api/get-opportunities-public-api/

Grant search and application integration
https://grants.gov/api/applicant
https://grants.gov/system-to-system/applicant-system-to-system

State and city procurement entry points
https://comptroller.texas.gov/purchasing/contracts/bid-opportunities.php
https://dallascityhall.com/departments/procurement/Pages/default.aspx
https://www.fortworthtexas.gov/departments/finance/purchasing/online-bidding-platform

Acceptance check. Restore a prior configuration without losing a proposal, waiver, receipt or approval. Record live, simulated, link-only and untested functions separately. Deliver evidence that every enabled connector uses the current official instructions.

## Prompt 34 — Bring Three Businesses

Place a Bring Three Businesses panel on each business dashboard. Show three invitation cards with business name, contact, preferred channel, industry, relationship, next step and last activity. Let the member choose a CRM prospect or enter a new business privately. Preview a branded invite describing the network, collaboration benefits, membership offer and a secure single-use enrollment link. Require sender approval and respect delivery preferences.

Treat three as an onboarding goal per sponsoring business. Allow replacements after declines, expiration or invalid invitations while preserving history. Never block ordinary access, generate commissions, waive dues or require referrals from invitees based on this goal. Offer each approved new business its own three cards. Keep recruitment separate from sales referrals.

Track invited, delivered, interested, applied, approved, monthly commitment accepted, first payment settled and active independently. Count distinct approved businesses. Normalize domains and verified entity identifiers, review shared domains manually and prevent self-referral. For competing invitations, let the applicant confirm the referring business and credit one sponsor only.

Show three progress counts for invitations, current monthly commitments and active paying members. The inviter sees limited progress with the invitee’s permission. Keep payment amounts, failed charge details and private application data with finance and the applicant. Let the association review conversion and retention by cohort.

Acceptance check. One invitee pays, one accepts monthly terms without payment and one declines. Show two commitments and one active paying business. Replace the declined card without deleting history. Reopening an accepted link cannot create a second subscription or duplicate referral credit.

## Prompt 35 — Monthly enrollment and member activation

Open the invitation on a branded mobile landing page. Show who invited the business, the association, what membership includes, plan price, currency, billing frequency, taxes or extras, first charge date, renewal terms and cancellation instructions. If pricing is missing, allow interest only. Do not collect a payment commitment for an unknown price.

Verify the recipient, match an existing business or start a new application, collect industry and trade preferences, and route for membership review. Confirm authority to enroll the business. Require a separate affirmative recurring-payment authorization for the displayed plan version. Save the exact terms, timestamp, business, representative and consent record. Send the applicant a copy. An inviter cannot enroll or authorize payment for someone else.

After approval and consent, use the payment workflow in prompt 16. Check for an existing subscription before creating one. On verified settlement, issue a receipt and activate paid benefits. Provide payment updates, cancellation and confirmation in the business portal. Route failures to a private recovery flow. Keep paid-through access, renewal intent and historical conversion as separate fields.

Trigger onboarding tasks for directory publication, social connections, first introduction, first event and three invitations. The founding association’s maintenance waiver does not change the dues its members agree to pay. Report actual eligible collections only after applying the platform waiver policy.

Acceptance check. Changing a plan price before acceptance requires a fresh preview. A duplicate provider event creates one receipt. A canceled renewal ends future commitments while preserving paid-through benefits. Inviter access never reveals financial records.

## Prompt 36 — Private business CRM and sales pipeline

Provide each business with Companies, People, Leads, Opportunities, Activities, Tasks, Documents, Quotes, Campaigns, Inbox, Reports and Settings. Maintain a separate association CRM for applicants, members, dues, sponsors and renewals. A directory listing is not permission to import another business’s contacts. Require an authorized handoff to copy approved fields across boundaries.

Build a contact timeline covering source, owner, tags, industry, communication permissions, meetings, notes, referrals, conversations, quotes, files and follow-up. Link multiple contacts to one company. Support custom fields, saved filters, bulk assignment, CSV import with preview, duplicate review, reversible merge, export and archived records. Respect field permissions on all views.

Create editable pipelines for prospecting, membership, sales, bids, grants and renewals. Start sales with new lead, contacted, qualified, appointment, proposal, negotiation, won or lost. Track deal value, currency, expected close, owner, next task, probability and loss reason. Calculate weighted forecasts separately from collected revenue. Convert approved quotes to tracked orders and link invoices and paid receipts without duplicating transactions.

Give owners task aging, lead source, response time, pipeline conversion, win rate, recurring dues and renewal reports. Log reassignment and offboarding. Require role-based access for owners, managers, representatives and finance. Let staff transfer open tasks when a teammate leaves.

Acceptance check. Import the same contact twice, merge and undo. Convert one referral into a deal and a quote. Verify it appears once in reports. A network administrator cannot search a business’s private sales notes or download its customer list.

## Prompt 37 — Messages, reminders and social connections

Create a unified inbox for one-to-one messages, team conversations, invitation replies, event threads and approved social interactions. Link conversations to CRM records. Show sender identity, current business, originating channel, delivery state, assigned teammate and next action. Support search, attachments, read status, mute, block, reporting and internal notes that never reach external recipients.

From the directory, offer Message, Request Introduction, Book Meeting, Collaborate and Connect on Social. Show only authorized links. Let both members confirm an introduction and choose which profiles to visit. Suggest a co-hosted event or a reciprocal spotlight. Never treat a click as a confirmed follow, connection or completed post.

Add a rules editor for invitations, missing profiles, unanswered inquiries, upcoming meetings, bid deadlines, grant revisions, renewals and overdue tasks. Configure trigger, delay, time zone, quiet hours, sender, template, stop conditions and maximum sends. Default to internal tasks. Enable email, SMS, push or social delivery only through authorized channels with appropriate recipient preferences and approved templates.

For Bring Three Businesses, suggest a follow-up task after three days and a final task after seven days. Make timing editable. Stop on reply, opt-out, decline, expiry, enrollment or manual pause. Cancel queued sends when conditions change. Keep unsubscribed recipients suppressed across imports. Never send the same reminder twice after a restart.

Acceptance check. Reply to an invitation immediately before a reminder executes. Verify the reminder stops and a CRM task appears. A private note stays internal. Disconnect a social account and verify queued sends stop. A directory contact can decline further messages.

## Prompt 38 — Test the app and prepare the 30-day pilot

Run the app end to end in staging as each role. Verify invitation through approval, search and contact visibility, support request review, two spotlights, voluntary sharing, consent-based referrals, RSVP, whiteboard follow-up, blocked access after suspension, moderation, audit records and correctly labeled analytics. Cover phone and desktop layouts, keyboard navigation, duplicate actions, expired links, failed email delivery and deployment rollback. Fix failures and repeat affected checks. Report the exact commands and outcomes.

Test three invitation paths, recurring authorization, CRM isolation, reminder cancellation, bid receipts and grant blocking rules. Include active paying members, projects pursued and reviewed grant drafts in the pilot report.

Before the pilot, run a second network alongside the first in staging. Test delegated administration, reciprocal appearances, group-owned publishing, partner websites, manual and connected sharing, and waiver expiration, brand isolation and a complete simulated billing cycle. Include the results and disabled integrations in the handoff.

Prepare an operator runbook with setup, environment variable names, migrations, backup and restore, initial administrator provisioning, notification configuration, deployment and rollback. Give members a short onboarding guide explaining how to complete a profile, ask for support, share approved materials and follow up on referrals.

Configure a 30-day pilot. Invite the approved founding group, collect one specific support request per participating business and schedule the first two spotlights. Assign membership review, content review, event coordination and support to designated operators. Review activity and problems weekly and produce an end-of-pilot summary covering adoption, promotion, introductions, booked conversations and collaborations where reported. Let leadership set expansion goals once pilot data is available.

Acceptance check. Deliver the working staging app, source repository, migration instructions, test results, operator runbook and draft pilot schedule. Record unresolved items with owners and impact. Block launch for broken access control, consent failures, failed restore, unresolved release-blocking defects or unapproved production ownership and operating responsibilities. Release and send member invitations only after operator approval.
