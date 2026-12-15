# Hosting TheNetDFW.com

This guide covers running the website (apps/web), the API (apps/api) and its worker on any host that runs Node 22 or containers. Nothing here buys a service, changes DNS, turns on email or publishes the site. Each of those steps belongs to the owner and needs his approval.

## What runs

| Part | Image | Port | Health check |
|---|---|---|---|
| Website | apps/web/Dockerfile | 3000 | /api/health (reports the site and whether it reaches the API) |
| API | apps/api/Dockerfile | 4000 | /health |
| Worker (jobs, automations, outbox) | apps/api/Dockerfile with the worker command | none | process stays up |
| Database | PostgreSQL 16 | 5432 | pg_isready |

The website talks to the API only from its server. Browsers never call the API directly, so the API can stay on a private network.

## Website settings

| Name | Value | Notes |
|---|---|---|
| THENET_API_URL | Private address of the API | Server side only |
| SITE_URL | https://thenetdfw.com once the domain points at the host | Controls secure cookies; https turns them on |
| THENET_ASSOCIATION | the-net | Network slug sent with every API request |
| PUBLIC_INDEXING | off | Set at build time. Leave off until launch is approved; robots.txt then blocks everything and every page carries noindex |

## API settings

Every name is in apps/api/src/config.ts. The ones that keep the platform safe before launch are these, and their defaults are already the safe values.

| Name | Pre-launch value | What it holds back |
|---|---|---|
| PAYMENTS_LIVE | off | No card is charged anywhere |
| COMMUNICATIONS_MODE | outbox_only | Email and texts are written to the outbox and never sent |
| PUBLIC_INDEXING | off | Public profiles are not indexed |
| MALWARE_SCAN | required | Uploads are scanned before use |
| ANTHROPIC_API_KEY | unset | AI agents stay off until the provider is approved |

FIELD_ENCRYPTION_KEY must be 64 random hex characters (openssl rand -hex 32), kept in the host's secret store and never committed.

## First start on a new database

1. Create the two roles with scripts/bootstrap-roles.sql (owner for migrations, app for the running service).
2. Run pnpm db:migrate with the owner connection.
3. Insert the founding network once: insert into associations(slug, name, status, founding) values ('the-net', 'THE NET', 'active', true);
4. Start the API, the worker and the website, then open /api/health on the website and check that api reads ok.

## Domain steps for the owner

These are listed for reference only. This project does not change DNS records.

1. In the registrar for TheNetDFW.com, point the root and www records at the host the owner chooses.
2. Turn on the host's free TLS certificate for both names.
3. Set SITE_URL to https://thenetdfw.com and restart the website.
4. When launch is approved, rebuild the website with PUBLIC_INDEXING=on.

## Local preview

From the repository root with PostgreSQL running:

    pnpm install
    cd apps/api && set -a && . ./api.env && set +a && npx tsx src/main.ts
    cd apps/web && npx next build && npx next start -p 3000
    cd apps/web && node --test test/*.test.mjs
