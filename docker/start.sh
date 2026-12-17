#!/bin/sh
# Точка входа образа: какой сервис запускать, задаёт переменная SERVICE_ROLE.
#   api (по умолчанию) — миграции базы + сервер API и Mini App
#   bot                — Telegram-бот
#   worker             — фоновые задачи
set -e
case "${SERVICE_ROLE:-api}" in
  api)
    if [ -z "${DATABASE_URL}" ]; then
      echo "ОШИБКА: не задан DATABASE_URL (адрес базы PostgreSQL)." >&2
      echo "Railway: добавьте в проект PostgreSQL и в Variables сервиса api укажите DATABASE_URL=\${{Postgres.DATABASE_URL}}" >&2
      echo "(вместо Postgres — точное имя сервиса базы на схеме проекта; проще выбрать из подсказки, начав вводить \${{)." >&2
      exit 1
    fi
    cd /app/apps/api
    node_modules/.bin/prisma migrate deploy
    exec node dist/server.js
    ;;
  bot) exec node /app/apps/bot/dist/main.js ;;
  worker)
    if [ -z "${DATABASE_URL}" ] || [ -z "${REDIS_URL}" ]; then
      echo "ОШИБКА: воркеру нужны DATABASE_URL и REDIS_URL (ссылки на сервисы Postgres и Redis)." >&2
      exit 1
    fi
    exec node /app/apps/worker/dist/main.js ;;
  *)
    echo "Неизвестный SERVICE_ROLE='${SERVICE_ROLE}'. Допустимо: api, bot, worker" >&2
    exit 1
    ;;
esac
