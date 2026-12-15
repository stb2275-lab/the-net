# THE NET API and background worker (same image, different command). Build from the repository root:
#   docker build -f apps/api/Dockerfile -t thenet-api .
# API:    docker run --env-file api.env -p 4000:4000 thenet-api
# Worker: docker run --env-file api.env thenet-api pnpm --filter @thenet/api worker
FROM node:22-alpine
WORKDIR /repo
RUN corepack enable && apk add --no-cache python3 make g++
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY packages/db/package.json packages/db/
RUN pnpm install --frozen-lockfile --filter @thenet/api... --filter @thenet/db...
COPY packages/db packages/db
COPY apps/api apps/api
ENV NODE_ENV=production
USER node
EXPOSE 4000
CMD ["pnpm", "--filter", "@thenet/api", "start"]
