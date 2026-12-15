# ---- Build stage ----
FROM node:20.19.6-alpine3.22 AS builder

RUN corepack enable && corepack prepare pnpm@9.15.9 --activate

WORKDIR /app

# Copy workspace config
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* tsconfig.base.json ./

# Copy all package.json files for pnpm workspace resolution
COPY packages/sdk/package.json packages/sdk/package.json
COPY packages/dashboard/package.json packages/dashboard/package.json
COPY packages/scenarios-core/package.json packages/scenarios-core/package.json
COPY packages/scorecards-core/package.json packages/scorecards-core/package.json
COPY packages/server/package.json packages/server/package.json
COPY packages/cli/package.json packages/cli/package.json

# Install all dependencies
RUN pnpm install --frozen-lockfile || pnpm install

# Copy SDK source and build it (dashboard depends on @chanl/eval-sdk)
COPY packages/sdk/ packages/sdk/
RUN pnpm --filter @chanl/eval-sdk build

# Copy dashboard source
COPY packages/dashboard/ packages/dashboard/

# Public ServiceCheck uses a relative URL so the browser talks to the same HTTPS origin. Legacy
# deployments may override these build arguments explicitly.
ARG NEXT_PUBLIC_CHANL_EVAL_SERVER=/api/v1
ARG NEXT_PUBLIC_SERVICECHECK_MODE=false
ENV NEXT_PUBLIC_CHANL_EVAL_SERVER=$NEXT_PUBLIC_CHANL_EVAL_SERVER
ENV NEXT_PUBLIC_SERVICECHECK_MODE=$NEXT_PUBLIC_SERVICECHECK_MODE

# Build the Next.js app (output: 'standalone' in next.config.ts)
RUN pnpm --filter @chanl/eval-dashboard build

# ---- Runtime stage ----
FROM node:20.19.6-alpine3.22

WORKDIR /app

# Next.js standalone output in a monorepo places server.js at the package's
# relative path inside .next/standalone/
COPY --from=builder /app/packages/dashboard/.next/standalone ./
COPY --from=builder /app/packages/dashboard/.next/static packages/dashboard/.next/static
COPY --from=builder /app/packages/dashboard/public packages/dashboard/public

ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

EXPOSE 3000

USER node

CMD ["node", "packages/dashboard/server.js"]
