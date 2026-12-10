# API image. NOTE: written for the foundation sprint but not yet built in CI (no Docker on the author's machine);
# verify with `docker build -f infra/api.Dockerfile .` before the first staging deploy.
FROM node:24-alpine AS build
RUN npm install -g pnpm@12.21.0
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @amigo/shared build && pnpm --filter @amigo/db build && pnpm --filter @amigo/api build

FROM node:24-alpine AS run
RUN npm install -g pnpm@12.21.0
WORKDIR /repo
ENV NODE_ENV=production
COPY --from=build /repo /repo
USER node
EXPOSE 4000
CMD ["node", "apps/api/dist/main"]
