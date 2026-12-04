# syntax=docker/dockerfile:1.7
FROM node:22-alpine AS build
WORKDIR /repo

RUN apk add --no-cache python3 make g++

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY services/api/package.json services/api/package.json
RUN npm ci --workspace @insurecore/api --workspace @insurecore/shared --include-workspace-root

COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY services/api services/api
RUN npm run build -w @insurecore/api
RUN npm prune --omit=dev

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=4000 \
    STORAGE_DIR=/app/storage/documents

RUN addgroup -S app && adduser -S app -G app \
    && mkdir -p /app/storage/documents \
    && chown -R app:app /app

COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/package.json ./package.json
COPY --from=build /repo/services/api/dist ./dist
COPY --from=build /repo/services/api/openapi.yaml ./openapi.yaml
COPY --from=build /repo/services/api/migrations ./migrations
COPY --from=build /repo/services/api/docker-entrypoint.sh ./docker-entrypoint.sh

RUN chmod +x ./docker-entrypoint.sh && chown -R app:app /app
USER app

EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/healthz').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"

ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "dist/index.js"]
