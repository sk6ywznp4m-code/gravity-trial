# FORM AI

Персональный фитнес-ассистент внутри Telegram: Mini App (приложение, которое открывается прямо в Telegram) и бот.
Сейчас готов **этап 1**: вход через Telegram, анкета, расчёт нормы калорий и БЖУ, дневник питания, замеры и прогресс, настройки.
ИИ-тренер, фото еды, голос, тренировки и оплата — следующие этапы (см. [ROADMAP.md](ROADMAP.md)).

> Это инструкция для человека без опыта программирования. Делайте шаги по порядку.
> Если что-то не получилось — скопируйте текст ошибки целиком и пришлите разработчику
> (только **без** токенов и паролей).

---

## Содержание

1. [Из чего состоит проект](#1-из-чего-состоит-проект)
2. [Что нужно установить на компьютер](#2-что-нужно-установить-на-компьютер)
3. [Запуск на своём компьютере](#3-запуск-на-своём-компьютере)
4. [Создание Telegram-бота](#4-создание-telegram-бота)
5. [Ключи и где их взять](#5-ключи-и-где-их-взять)
6. [Публикация на Railway](#6-публикация-на-railway)
7. [Подключение Mini App к боту](#7-подключение-mini-app-к-боту)
8. [Как проверить, что всё работает](#8-как-проверить-что-всё-работает)
9. [Как обновлять проект](#9-как-обновлять-проект)
10. [Проверки и тесты](#10-проверки-и-тесты)
11. [Частые проблемы](#11-частые-проблемы)

---

## 1. Из чего состоит проект

| Часть | Папка | Что делает |
|---|---|---|
| Mini App | `apps/web` | Экран приложения в Telegram (React) |
| API | `apps/api` | Сервер: данные, вход, расчёты, база данных |
| Бот | `apps/bot` | Telegram-бот: команды, кнопка открытия приложения |
| Воркер | `apps/worker` | Фоновые задачи (сейчас — служебная очистка; позже — напоминания и ИИ) |
| Общая логика | `packages/shared` | Формулы калорий/БЖУ, проверки данных — одинаковые для всех частей и будущих iOS/Android-приложений |

Хранилища: **PostgreSQL** (все данные) и **Redis** (очереди, ограничение частоты запросов).

Документы: [SPEC.md](SPEC.md) — что делает продукт, [ARCHITECTURE.md](ARCHITECTURE.md) — как устроен,
[SECURITY.md](SECURITY.md) — безопасность, [PROGRESS.md](PROGRESS.md) — что сделано, [ROADMAP.md](ROADMAP.md) — план.

## 2. Что нужно установить на компьютер

1. **Node.js 22** — https://nodejs.org (кнопка «LTS»). Проверка в терминале: `node -v` → `v22...`.
2. **pnpm** — в терминале: `corepack enable` (входит в Node.js). Проверка: `pnpm -v`.
3. **Docker Desktop** — https://www.docker.com/products/docker-desktop/ (запускает базу данных одной командой).
4. **Git** — https://git-scm.com.

Терминал: на macOS — программа «Терминал», на Windows — «PowerShell».

## 3. Запуск на своём компьютере

```bash
# 1) Скачать проект
git clone https://github.com/sk6ywznp4m-code/gravity-trial.git form-ai
cd form-ai
git checkout claude/form-ai-fitness-app-e4vob0

# 2) Установить зависимости (2–3 минуты)
pnpm install

# 3) Создать файл настроек из шаблона
cp .env.example .env          # Windows PowerShell: Copy-Item .env.example .env

# 4) Запустить базу данных и Redis в Docker
docker compose up -d postgres redis

# 5) Создать таблицы и загрузить справочник продуктов + демо-пользователя
pnpm db:deploy
pnpm db:seed

# 6) Запустить всё приложение
pnpm dev
```

Откройте в браузере **http://localhost:5173** и нажмите **«Войти как демо-пользователь (DEV)»**.
Демо-пользователь и его данные **вымышленные** и существуют только в режиме разработки.

Вне Telegram вход возможен только через DEV-кнопку. Настоящий вход через Telegram работает, когда приложение открыто из бота (раздел 7).

Остановить: `Ctrl+C` в терминале, затем `docker compose stop`.

**Полезные адреса при локальном запуске:**
- http://localhost:3000/health — сервер жив;
- http://localhost:3000/docs — описание API (только не в production).

### Вариант «всё в Docker»

```bash
docker compose --profile app up --build                    # API + Mini App + воркер → http://localhost:3000
docker compose --profile app --profile bot up --build      # + бот (нужен TELEGRAM_BOT_TOKEN в .env)
```

## 4. Создание Telegram-бота

1. Откройте в Telegram **@BotFather** → `/newbot`.
2. Введите название (например, `FORM AI`) и имя пользователя, оканчивающееся на `bot` (например, `form_ai_coach_bot`).
3. BotFather пришлёт **токен** вида `1234567890:AA...`. Это пароль от бота:
   - вставьте его в `.env` в строку `TELEGRAM_BOT_TOKEN=`;
   - **никому не пересылайте**, не публикуйте в чатах и не добавляйте в код.
   - Если токен утёк — в @BotFather: `/revoke`, затем обновите значение везде.
4. Для локальной проверки бота: `pnpm dev:bot`. Напишите боту `/start`.
   Кнопка «Открыть приложение» появляется только когда `WEB_APP_URL` начинается с `https://` (требование Telegram) — то есть после публикации (раздел 6).

## 5. Ключи и где их взять

Полный список с пояснениями — в файле [.env.example](.env.example). Главное:

| Переменная | Где взять | Обязательна |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | @BotFather → `/newbot` | Да |
| `JWT_SECRET` | Сгенерировать: `openssl rand -hex 32` (или любой генератор паролей, 64 символа) | Да |
| `INTERNAL_API_TOKEN` | Сгенерировать: `openssl rand -hex 24` (одинаковый у API и бота) | Да для бота |
| `DATABASE_URL` | Локально — уже в шаблоне; на Railway — из сервиса PostgreSQL | Да |
| `REDIS_URL` | Локально — уже в шаблоне; на Railway — из сервиса Redis | Да для воркера |
| `OPENAI_API_KEY` | https://platform.openai.com/api-keys — **платно**, понадобится на этапе 2 | Пока нет |
| `USDA_API_KEY` | https://fdc.nal.usda.gov/api-key-signup — бесплатно, этап 2 | Пока нет |

Ключи хранятся **только** в `.env` на вашем компьютере и в разделе **Variables** на Railway.
Файл `.env` никогда не попадает в GitHub.

## 6. Публикация на Railway

Railway (https://railway.com) — хостинг, который сам собирает проект из GitHub. Платный по факту использования;
**создание и запуск сервисов — ваше решение**, разработчик этого не делает без вашего подтверждения.

Схема: один проект Railway, в нём 5 сервисов — **api** (сервер + Mini App), **bot**, **worker**, **Postgres**, **Redis**.
Все три сервиса собираются из одного репозитория; что именно запускать, задаёт переменная `SERVICE_ROLE` (`api` по умолчанию, `bot`, `worker`).

1. Зарегистрируйтесь на Railway через GitHub. **New Project → Deploy from GitHub repo** → выберите репозиторий.
   Это будет сервис **api**. В **Settings → Source** выберите ветку `claude/form-ai-fitness-app-e4vob0` (или `main` после слияния).
   Railway сам найдёт `Dockerfile` и `railway.json`.
2. В проекте: **New → Database → PostgreSQL** и **New → Database → Redis**.
3. Сервис **api → Variables** — добавьте:
   ```
   NODE_ENV=production
   DATABASE_URL=${{Postgres.DATABASE_URL}}
   REDIS_URL=${{Redis.REDIS_URL}}
   JWT_SECRET=<сгенерированная строка 64 символа>
   TELEGRAM_BOT_TOKEN=<токен от BotFather>
   INTERNAL_API_TOKEN=<сгенерированная строка>
   DEV_AUTH_ENABLED=false
   PORT=3000
   ```
4. Сервис **api → Settings → Networking → Generate Domain**. Получите адрес вида `https://form-ai-production.up.railway.app`.
   Добавьте в Variables: `WEB_APP_URL=<этот адрес>`.
5. Сервис **bot**: на схеме проекта **+ Create → GitHub Repo** → тот же репозиторий.
   В **Settings**: имя `bot`, ветка (Source → Branch) та же, что у api. Поле Config-as-code оставьте **пустым**.
   **Variables**:
     ```
     SERVICE_ROLE=bot
     NODE_ENV=production
     TELEGRAM_BOT_TOKEN=${{api.TELEGRAM_BOT_TOKEN}}
     INTERNAL_API_TOKEN=${{api.INTERNAL_API_TOKEN}}
     API_INTERNAL_URL=${{api.WEB_APP_URL}}
     WEB_APP_URL=${{api.WEB_APP_URL}}
     REDIS_URL=${{Redis.REDIS_URL}}
     BOT_MODE=polling
     ```
   Важно: бот должен работать **в одном экземпляре** (Replicas = 1), иначе Telegram вернёт ошибку конфликта.
6. Сервис **worker**: так же из репозитория, имя `worker`, та же ветка, Config-as-code пустой. Variables:
   ```
   SERVICE_ROLE=worker
   NODE_ENV=production
   DATABASE_URL=${{Postgres.DATABASE_URL}}
   REDIS_URL=${{Redis.REDIS_URL}}
   ```
7. Нажмите **Deploy**. При каждом запуске api сам применяет миграции базы и загружает справочник продуктов.

Название сервиса API в ссылках `${{api....}}` должно совпадать с именем сервиса в Railway (переименуйте сервис в `api` или поправьте ссылки).

## 7. Подключение Mini App к боту

Бот при запуске **сам** ставит кнопку меню «Открыть FORM AI» со ссылкой `WEB_APP_URL` и список команд.

Дополнительно (по желанию) в @BotFather:
- `/mybots` → ваш бот → **Bot Settings → Configure Mini App → Enable Mini App** → укажите `WEB_APP_URL`. Тогда приложение будет открываться по ссылке `https://t.me/<имя_бота>/app` и из профиля бота;
- `/setdescription`, `/setabouttext`, `/setuserpic` — описание и аватар.

## 8. Как проверить, что всё работает

1. Откройте `https://<ваш-домен>/health` → должно быть `{"ok":true}` (сервер запущен).
2. Откройте `https://<ваш-домен>/v1/health` → тоже `{"ok":true,...}`: этот адрес дополнительно проверяет связь с базой данных (при проблеме с базой будет ошибка 500).
3. В Telegram напишите боту `/start` → появится приветствие и кнопка «Открыть приложение».
4. Откройте приложение → примите условия → пройдите анкету → увидите норму калорий.
5. Добавьте продукт в дневник, закройте и снова откройте приложение — запись на месте.
6. Логи: Railway → сервис → **Deployments → View logs**.

## 9. Как обновлять проект

- Новая версия кода попадает в GitHub → Railway **сам** пересобирает и перезапускает сервисы.
- Изменения структуры базы применяются автоматически при старте api (`prisma migrate deploy`), данные сохраняются.
- Откат: Railway → сервис → **Deployments** → у предыдущей версии **Redeploy**.
  (Откат кода не откатывает базу — перед крупными обновлениями делайте резервную копию: Postgres → **Backups**.)
- Локально после `git pull`: `pnpm install && pnpm db:deploy`.

## 10. Проверки и тесты

```bash
pnpm typecheck     # проверка типов
pnpm lint          # проверка стиля кода
pnpm test          # модульные и интеграционные тесты (нужна запущенная база, см. раздел 3)
pnpm build         # сборка всех частей
pnpm test:e2e      # сквозные тесты в браузере (Playwright; нужен установленный Chromium: pnpm --filter @form/web exec playwright install chromium)
pnpm check         # всё сразу, кроме e2e
```

Тесты используют **отдельную** базу `form_ai_test` (создаётся автоматически в Docker) и полностью её очищают.
Тесты откажутся запускаться, если в имени базы нет слова `test`.

## 11. Частые проблемы

| Симптом | Что делать |
|---|---|
| `DATABASE_URL ... invalid` / `ECONNREFUSED 5432` | Не запущена база: `docker compose up -d postgres redis` |
| В Telegram «Не удалось войти» | Проверьте, что `TELEGRAM_BOT_TOKEN` у api **тот же**, что у бота, и что приложение открыто из этого бота |
| Нет кнопки «Открыть приложение» | `WEB_APP_URL` должен начинаться с `https://` |
| Бот пишет `409 Conflict` | Запущены две копии бота (например, локально и на Railway) — остановите одну |
| `JWT_SECRET ... dev-only` при старте | В production нужен свой секрет (раздел 5) |
| Порт занят | Закройте старый запуск (`Ctrl+C`) или поменяйте `PORT` в `.env` |
