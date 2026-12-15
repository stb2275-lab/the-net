# TheNetDFW.com website. Build from the repository root:
#   docker build -f apps/web/Dockerfile --build-arg PUBLIC_INDEXING=off -t thenet-web .
# PUBLIC_INDEXING is fixed at build time (robots.txt and the noindex header). Keep it off until launch is approved.
FROM node:22-alpine AS build
WORKDIR /repo
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @thenet/web...
COPY apps/web apps/web
ARG PUBLIC_INDEXING=off
ARG SITE_URL=https://thenetdfw.com
ENV PUBLIC_INDEXING=$PUBLIC_INDEXING SITE_URL=$SITE_URL NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @thenet/web build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
HEALTHCHECK CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "apps/web/server.js"]
