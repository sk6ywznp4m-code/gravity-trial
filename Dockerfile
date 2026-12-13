# Один образ для всех сервисов FORM AI. Что запускать, задаёт переменная SERVICE_ROLE:
#   api (по умолчанию) — миграции, затем API + Mini App
#   bot                — Telegram-бот
#   worker             — фоновые задачи
# Подробно — README.md, раздел «Railway».

# Официальный образ Node.js. Зеркало public.ecr.aws реже упирается в лимиты Docker Hub;
# можно заменить: docker build --build-arg NODE_IMAGE=node:22-bookworm-slim .
ARG NODE_IMAGE=public.ecr.aws/docker/library/node:22-bookworm-slim

FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable \
  && apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
# Манифесты отдельным слоем, чтобы установка зависимостей кэшировалась.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/bot/package.json apps/bot/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/

# ---------- сборка ----------
FROM base AS build
RUN pnpm install --frozen-lockfile --ignore-scripts && pnpm rebuild
COPY . .
# prisma generate читает prisma.config.ts, которому нужен DATABASE_URL; к базе он не подключается.
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
# Mini App обращается к API по относительному пути /v1 — тот же домен, CORS не нужен.
ENV VITE_API_URL=""
RUN pnpm --filter @form/shared build \
  && pnpm --filter @form/api build \
  && pnpm --filter @form/bot build \
  && pnpm --filter @form/worker build \
  && pnpm --filter @form/web build

# ---------- запуск ----------
FROM base AS runtime
# Только production-зависимости серверных пакетов (без инструментов сборки и фронтенда).
# Движок миграций Prisma скачивается при сборке (prisma version), а не при старте сервера.
RUN pnpm install --frozen-lockfile --prod --ignore-scripts --filter '!@form/web' && pnpm rebuild \
  && cd apps/api && node_modules/.bin/prisma version
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/api/prisma apps/api/prisma
COPY --from=build /app/apps/api/prisma.config.ts apps/api/prisma.config.ts
COPY --from=build /app/apps/bot/dist apps/bot/dist
COPY --from=build /app/apps/worker/dist apps/worker/dist
COPY --from=build /app/apps/web/dist apps/web/dist
COPY docker/start.sh /app/docker/start.sh
# Сервер работает от пользователя node: папке движков Prisma нужны права на запись.
RUN chown -R node:node /app/node_modules/.pnpm/@prisma+engines@*
ENV NODE_ENV=production PORT=3000 WEB_DIST_DIR=/app/apps/web/dist
USER node
EXPOSE 3000
WORKDIR /app/apps/api
CMD ["sh", "/app/docker/start.sh"]
