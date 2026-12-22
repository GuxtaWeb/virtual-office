# Imagens de produção do Virtual Office. O contexto é a raiz do repositório.
# Alvos: `api` (que também aplica as migrations, com outro comando) e `web`.
FROM node:26-slim AS node
WORKDIR /app
# O motor de migrations do Prisma usa o OpenSSL do sistema.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Só os package.json: mudar o código não reinstala as dependências.
FROM node AS manifests
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/avatar/package.json packages/avatar/
COPY packages/db/package.json packages/db/
COPY packages/game/package.json packages/game/
COPY packages/shared/package.json packages/shared/
COPY e2e/package.json e2e/

FROM manifests AS source
RUN npm ci --no-audit --no-fund
COPY . .

FROM source AS api-build
RUN npx turbo run build --filter=@vo/api

FROM manifests AS api
ENV NODE_ENV=production
RUN npm ci --omit=dev --no-audit --no-fund -w @vo/api -w @vo/db -w @vo/shared \
  && npm cache clean --force
COPY --from=api-build /app/packages/shared/dist packages/shared/dist
COPY --from=api-build /app/packages/db/dist packages/db/dist
COPY packages/db/prisma packages/db/prisma
COPY packages/db/prisma.config.ts packages/db/
COPY --from=api-build /app/apps/api/dist apps/api/dist
USER node
EXPOSE 4000
CMD ["node", "apps/api/dist/main.js"]

FROM source AS web-build
# O endereço público fica embutido nas páginas: mudou o domínio, gere a imagem de novo.
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL NEXT_OUTPUT=standalone NEXT_TELEMETRY_DISABLED=1
RUN test -n "$NEXT_PUBLIC_API_URL" && npx turbo run build --filter=@vo/web

FROM node AS web
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
COPY --from=web-build /app/apps/web/.next/standalone ./
COPY --from=web-build /app/apps/web/.next/static apps/web/.next/static
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
