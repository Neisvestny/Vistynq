# Production image for the Vistynq SPA and edge nginx.
# Build context: repository root

FROM node:22-alpine AS build

WORKDIR /repo

# npm is more predictable than corepack signature verification in CI images.
RUN npm install -g pnpm@12.23.0

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY apps/frontend/package.json apps/frontend/package.json
# Keep every workspace importer in the lockfile valid, even though only the
# frontend workspace is installed.
COPY apps/backend/package.json apps/backend/package.json

# --ignore-scripts skips the root "prepare" hook (it needs .git, which is not
# part of the build context). vue-demi already ships a Vue 3 entrypoint, so no
# postinstall is required for this workspace.
RUN pnpm install --frozen-lockfile --filter frontend... --ignore-scripts

COPY apps/frontend apps/frontend

RUN pnpm --filter frontend build


FROM nginx:1.27-alpine AS runtime

COPY docker/nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY docker/nginx/app.conf /etc/nginx/conf.d/default.conf
COPY docker/nginx/media.conf /etc/nginx/conf.d/media.conf
COPY --from=build /repo/apps/frontend/dist /usr/share/nginx/html

EXPOSE 8080 8081

HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=8 \
    CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
