# THE NET platform architecture

## One system of record

THE NET runs on one PostgreSQL database and one API. The public website (Next.js), the iOS and Android apps (Expo React Native) and the administrative command center all call the same versioned API at `/v1`. There is one account system. Web browsers hold the session in an httpOnly cookie; the mobile apps hold the same kind of session token in the device keychain or keystore. Nothing keeps a second copy of member, business, event, product, sponsor or CRM records.

## Layout

| Path | Purpose |
| --- | --- |
| `apps/api` | Fastify API, background worker, OpenAPI generation |
| `apps/web` | Public website, member dashboard and admin command center |
| `apps/mobile` | iOS and Android app |
| `packages/db` | SQL migrations and the migration runner |
| `packages/shared` | Types, validation and English and Spanish strings used by every app |
| `scripts` | Database role bootstrap and local database reset |
| `docs` | Architecture, operations, API and audit documentation |

## Tenant isolation

Every request runs inside a database transaction that sets `app.user_id` and `app.mfa`. The API connects as `thenet_app`, a role without `BYPASSRLS`, so row level security policies decide which rows a request can see or change. A bug that forgets a `where business_id = ...` clause still cannot return another member's private records. Background jobs and verified webhooks use the owner connection and never take input from an unauthenticated caller without verification.

Administrators reach a member's private workspace (CRM, messages, orders) only through a break-glass grant that requires a written reason, lasts at most 24 hours, needs a multifactor-verified session and is written to the audit log.

## Administrative powers

Administrative roles are granular (membership, content moderation, Spotlight, events, sponsors, finance, security, communities, AI agents, support, data export). The database function `app.has_perm` returns true only on a session that passed multifactor authentication, so the rule holds at the data layer as well as in the API. Admin sessions expire after 30 minutes idle.

## Audit trail

`audit_log` is append-only. Update and delete are revoked from the runtime role and blocked by trigger for everyone. Each row stores the SHA-256 of the previous row's hash plus its own content, so `app.audit_verify()` detects any edited or removed row, even one made by someone with owner access who disables the trigger.

## Release switches

Payments, outbound communications and public search indexing each default to off through environment settings (`PAYMENTS_LIVE`, `COMMUNICATIONS_MODE`, `PUBLIC_INDEXING`). The admin command center also has emergency controls that pause payments, public publishing, communications, signups and AI agents without a deploy.
