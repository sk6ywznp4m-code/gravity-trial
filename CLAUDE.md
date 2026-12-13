# CLAUDE.md — правила работы над FORM AI

Контекст: [SPEC.md](SPEC.md) (продукт), [ARCHITECTURE.md](ARCHITECTURE.md) (устройство), [PROGRESS.md](PROGRESS.md) (состояние),
[ROADMAP.md](ROADMAP.md) (этапы), [SECURITY.md](SECURITY.md).
Владелец пишет по-русски и не программист: отчёты и пользовательские тексты — на русском, простым языком.

## Обязательные правила
- Не удалять существующие файлы без необходимости. Gravity Trial — отдельное приложение, в этот проект его не добавлять.
- Не выдумывать результаты тестов: в отчётах — только реально запущенные команды и их вывод.
- Перед завершением этапа: `pnpm typecheck && pnpm lint && pnpm test && pnpm build` и `pnpm test:e2e`; обновить PROGRESS.md.
- Без подтверждения владельца — никаких платных операций, публикаций в production, удаления пользовательских данных,
  изменений внешней инфраструктуры (Railway, BotFather, DNS), включения реальных платежей.
- Ключи — только в переменных окружения; новые переменные добавлять в `.env.example` с пояснением, где их взять.
  Никогда не коммитить токены и не просить присылать их в чат.
- Неподключённый внешний сервис: интерфейс + тестовый адаптер, в UI — «скоро». Не выдавать заглушку за работающую функцию.
- Демо-данные — только в DEV-режиме (`isDemo`, `NODE_ENV != production`).
- Не утверждать юридическое соответствие без проверки юристом.
- Планировать под будущие iOS/Android: новая логика — в `packages/shared`, новые эндпоинты — в `/v1` с zod-схемами (попадают в OpenAPI).

## Предметные правила
- Калории/БЖУ/порции считаются кодом в `packages/shared`, никогда моделью ИИ. Изменение формулы → поднять `FORMULA_VERSION`, обновить тесты.
- Шаги и работа: берётся максимум коэффициентов, тренировки — отдельным слагаемым (без двойного учёта).
- Рассчитанные метрики помечать `source: "calculated"`; приблизительные записи — `isApproximate`.
- XP/серии — игровой слой, не влияет на нормы.
- Данные о здоровье — только при согласии `health_data`.
- ИИ — только при согласии `ai_processing`, через `requireAi` + `recordUsage`; ИИ возвращает блюда и граммы, не калории.
  Фото/аудио не сохранять. Результат ИИ — всегда черновик с подтверждением пользователем. Тестовый ИИ (`dev`) — не в production.
- Демо-профиль с дискомфортом в пояснице: не назначать автоматически упражнения с осевой нагрузкой на поясницу (этап 3).
- Время — UTC в БД, дата дня — `local_date` по часовому поясу пользователя (функции в `packages/shared/src/dates.ts`).

## Команды
```bash
pnpm install
docker compose up -d postgres redis       # или локальные postgres/redis
pnpm db:deploy && pnpm db:seed            # миграции, справочник, демо-пользователь
pnpm dev                                  # api :3000, web :5173, bot, worker
pnpm typecheck | lint | test | build      # проверки
pnpm test:e2e                             # Playwright (api :3100, web :5174, тестовая БД)
pnpm db:migrate                           # новая миграция (dev); CHECK-ограничения дописывать SQL-миграцией
```
Тестовая БД — `DATABASE_URL_TEST` (имя обязано содержать `test`, тесты делают TRUNCATE).

## Технические заметки
- Prisma 7: генератор `prisma-client` → `apps/api/src/generated/prisma` (не коммитится), адаптер `@prisma/adapter-pg`,
  импорт `./generated/prisma/client.js`. Конфиг — `apps/api/prisma.config.ts`.
- Внутри транзакции Prisma запросы выполнять последовательно (не `Promise.all`).
- TypeScript закреплён на ~6.0 (ограничение typescript-eslint). `@playwright/test` закреплён под установленный Chromium.
- В production API раздаёт `apps/web/dist` (`WEB_DIST_DIR`) и ставит `frame-ancestors` для Telegram — не включать `X-Frame-Options`.
- Новые маршруты: схема zod из `@form/shared`, `preHandler: app.authenticate`, фильтр по `req.userId`, ошибки через `lib/errors.ts`.
- Тексты UI — в `apps/web/src/locales/ru.ts` (источник типа `Messages`) и `en.ts`.
- Ветка разработки: `claude/form-ai-fitness-app-e4vob0`. PR — только по просьбе владельца.
