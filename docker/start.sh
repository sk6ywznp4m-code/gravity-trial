#!/bin/sh
# Точка входа образа: какой сервис запускать, задаёт переменная SERVICE_ROLE.
#   api (по умолчанию) — миграции базы + сервер API и Mini App
#   bot                — Telegram-бот
#   worker             — фоновые задачи
set -e
case "${SERVICE_ROLE:-api}" in
  api)
    cd /app/apps/api
    node_modules/.bin/prisma migrate deploy
    exec node dist/server.js
    ;;
  bot) exec node /app/apps/bot/dist/main.js ;;
  worker) exec node /app/apps/worker/dist/main.js ;;
  *)
    echo "Неизвестный SERVICE_ROLE='${SERVICE_ROLE}'. Допустимо: api, bot, worker" >&2
    exit 1
    ;;
esac
