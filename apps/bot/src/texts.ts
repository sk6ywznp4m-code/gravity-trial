import type { BotSummary } from "./api-client.js";

export type BotLocale = "ru" | "en";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

type Params = { name?: string; s?: BotSummary };

const ru: Record<string, (p: Params) => string> = {
  openApp: () => "Открыть FORM AI",
  welcome: (p) =>
    `Привет, ${esc(p.name ?? "")}! 👋\n\n<b>FORM AI</b> — твой персональный фитнес-ассистент: питание, тренировки и прогресс в одном месте.\n\nОткрой приложение, чтобы пройти короткую анкету и получить свою норму калорий и БЖУ.\n\n<i>FORM AI — фитнес-помощник, а не замена врачу.</i>`,
  noWebApp: () => "Mini App ещё не опубликовано (WEB_APP_URL не задан или не https). Обратитесь к администратору.",
  app: () => "Открыть приложение:",
  food: () => "Дневник питания — в приложении. Распознавание еды по фото и голосу появится на следующем этапе разработки.",
  workout: () => "Тренировочный модуль (программы, активная тренировка, таймер отдыха) — в разработке, этап 3.",
  coach: () => "ИИ-тренер появится на этапе 2. Пока в приложении доступны норма питания, дневник и замеры.",
  settings: () => "Настройки профиля, нормы и уведомлений — в приложении:",
  help: () =>
    "<b>Команды</b>\n/start — регистрация и запуск\n/app — открыть приложение\n/food — питание\n/workout — тренировки\n/progress — мой прогресс\n/coach — ИИ-тренер\n/settings — настройки\n/help — помощь\n\nВопросы и обратная связь — ответьте на это сообщение.",
  needOnboarding: () => "Сначала пройдите анкету в приложении — после этого здесь появится сводка.",
  progress: ({ s }) => {
    if (!s) return "";
    const n = s.nutrition;
    const lines = [`<b>Сегодня</b>`];
    lines.push(
      n.target
        ? `🍽 ${Math.round(n.eaten.kcal)} из ${n.target.kcal} ккал · Б ${Math.round(n.eaten.proteinG)}/${n.target.proteinG} г`
        : `🍽 ${Math.round(n.eaten.kcal)} ккал`,
    );
    if (s.weight.value != null) {
      const ch = s.weight.change != null ? ` (${s.weight.change > 0 ? "+" : ""}${s.weight.change} кг от старта)` : "";
      lines.push(`⚖️ ${s.weight.value} кг${ch}, замер ${s.weight.date}`);
    }
    lines.push(`🔥 Серия: ${s.streakDays} дн.`);
    return lines.join("\n");
  },
  photoPurpose: () => "Что на фото?",
  photoFood: () => "🍽 Еда",
  photoBody: () => "🧍 Фото прогресса тела",
  photoOther: () => "Другое",
  photoFoodSoon: () =>
    "Распознавание еды по фото появится на этапе 2. Фото не сохранено. Пока добавьте блюдо вручную в дневнике:",
  photoBodyPrivate: () =>
    "Фото прогресса загружаются только в приватном разделе приложения после отдельного согласия (этап 4). Это фото не сохранено.",
  photoOtherReply: () => "Понял. Фото не сохранено.",
  voiceSoon: () => "Голосовой дневник появится на этапе 2. Голосовое сообщение не сохранено.",
  textFallback: () => "Я пока понимаю команды — см. /help. Записать еду можно в приложении:",
};

const en: Record<string, (p: Params) => string> = {
  ...ru,
  openApp: () => "Open FORM AI",
  welcome: (p) =>
    `Hi, ${esc(p.name ?? "")}! 👋\n\n<b>FORM AI</b> is your personal fitness assistant: nutrition, training and progress in one place.\n\nOpen the app to complete a short questionnaire and get your calorie and macro targets.\n\n<i>FORM AI is a fitness assistant, not a substitute for a doctor.</i>`,
  noWebApp: () => "The Mini App is not published yet (WEB_APP_URL is empty or not https).",
  app: () => "Open the app:",
  food: () => "The food diary is in the app. Photo and voice food logging is coming in the next stage.",
  workout: () => "The workout module is in development (stage 3).",
  coach: () => "The AI coach is coming in stage 2.",
  settings: () => "Profile, targets and notifications settings are in the app:",
  help: () =>
    "<b>Commands</b>\n/start — sign up\n/app — open the app\n/food — nutrition\n/workout — workouts\n/progress — my progress\n/coach — AI coach\n/settings — settings\n/help — help",
  needOnboarding: () => "Please complete the questionnaire in the app first.",
  photoPurpose: () => "What's in the photo?",
  photoFood: () => "🍽 Food",
  photoBody: () => "🧍 Body progress photo",
  photoOther: () => "Other",
  photoFoodSoon: () => "Food photo recognition is coming in stage 2. The photo was not saved. Add the meal manually for now:",
  photoBodyPrivate: () => "Progress photos are uploaded only in the private section of the app after separate consent (stage 4). This photo was not saved.",
  photoOtherReply: () => "Got it. The photo was not saved.",
  voiceSoon: () => "Voice logging is coming in stage 2. The voice message was not saved.",
  textFallback: () => "I understand commands for now — see /help. Log food in the app:",
};

export function t(locale: BotLocale, key: string, params: Params = {}): string {
  const dict = locale === "ru" ? ru : en;
  const fn = dict[key] ?? ru[key];
  return fn ? fn(params) : key;
}
