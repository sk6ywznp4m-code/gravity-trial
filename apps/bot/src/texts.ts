import type { RecognitionDto } from "@form/shared";
import type { BotSummary } from "./api-client.js";

export type BotLocale = "ru" | "en";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

type Params = { name?: string; s?: BotSummary; r?: RecognitionDto };

const kcal = (v: number) => Math.round(v);

const ru: Record<string, (p: Params) => string> = {
  openApp: () => "Открыть Fit AI",
  welcome: (p) =>
    `Привет, ${esc(p.name ?? "")}! 👋\n\n<b>Fit AI</b> — твой персональный фитнес-ассистент: питание, тренировки и прогресс в одном месте.\n\nОткрой приложение, чтобы пройти короткую анкету и получить свою норму калорий и БЖУ.\n\n<i>Fit AI — фитнес-помощник, а не замена врачу.</i>`,
  noWebApp: () => "Mini App ещё не опубликовано (WEB_APP_URL не задан или не https). Обратитесь к администратору.",
  app: () => "Открыть приложение:",
  food: () => "Пришлите фото еды или голосовое сообщение («200 г гречки и куриная грудка») — я распознаю и подготовлю запись. Дневник питания — в приложении:",
  reminders: () =>
    "🔔 Напоминания настраиваются в приложении: утренняя мотивация, тренировка в ваше время, вечерний итог по питанию и взвешивание. Можно выбрать время, тихие часы или выключить любое.",
  workout: () => "🏋️ Ваша программа тренировок — в приложении: подобрана по анкете с учётом оборудования и ограничений. Там же — тренировка с таймером отдыха, рекорды и история.",
  coach: () => "ИИ-тренер — в приложении: спросите про питание, тренировки или восстановление.",
  settings: () => "Настройки профиля, нормы и уведомлений — в приложении:",
  help: () =>
    "<b>Команды</b>\n/start — регистрация и запуск\n/app — открыть приложение\n/food — питание\n/workout — тренировки\n/reminders — напоминания\n/progress — мой прогресс\n/coach — ИИ-тренер\n/settings — настройки\n/help — помощь\n\nВопросы и обратная связь — ответьте на это сообщение.",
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
  recognizing: () => "Распознаю… это займёт несколько секунд.",
  recognized: ({ r }) => {
    if (!r) return "";
    if (!r.items.length) return `Еду распознать не удалось${r.note ? `: ${r.note}` : "."} Добавьте блюдо в приложении:`;
    const lines = [r.isDevStub ? "Черновик (тестовый режим, ИИ ненастоящий):" : "Черновик — проверьте граммы перед сохранением:"];
    for (const i of r.items) {
      lines.push(`• ${i.name} — ${i.grams} г${i.nutrients ? ` · ${i.isApproximate ? "≈" : ""}${kcal(i.nutrients.kcal)} ккал` : " · нет данных"}`);
    }
    lines.push(`Итого ≈ ${kcal(r.totals.kcal)} ккал · Б ${kcal(r.totals.proteinG)} / Ж ${kcal(r.totals.fatG)} / У ${kcal(r.totals.carbsG)} г`);
    lines.push("", "В дневник ничего не записано, пока вы не подтвердите. Фото и аудио не сохраняются.");
    return lines.join("\n");
  },
  reviewButton: () => "✅ Проверить и сохранить",
  aiConsentNeeded: () => "Чтобы распознавать еду, разрешите обработку с помощью ИИ: откройте приложение и нажмите «Фото» в разделе «Питание».",
  aiNotConfigured: () => "Распознавание еды пока не подключено. Добавьте блюдо вручную в приложении:",
  aiLimit: () => "Дневной лимит распознаваний исчерпан. Он обновится завтра.",
  voiceUnavailable: () => "Голосовой ввод пока не подключён. Пришлите фото еды или опишите блюдо в приложении:",
  aiFailed: () => "Не получилось распознать. Попробуйте ещё раз или добавьте блюдо вручную:",
  needStart: () => "Сначала нажмите /start.",
  fileTooBig: () => "Файл слишком большой. Пришлите фото поменьше или голосовое до 2 минут.",
  photoBodyPrivate: () =>
    "Фото прогресса загружаются только в приватном разделе приложения после отдельного согласия (этап 4). Это фото не сохранено.",
  photoOtherReply: () => "Понял. Фото не сохранено.",
  textFallback: () => "Чтобы записать еду, пришлите фото или голосовое сообщение. Команды — /help. Приложение:",
};

const en: Record<string, (p: Params) => string> = {
  ...ru,
  openApp: () => "Open Fit AI",
  welcome: (p) =>
    `Hi, ${esc(p.name ?? "")}! 👋\n\n<b>Fit AI</b> is your personal fitness assistant: nutrition, training and progress in one place.\n\nOpen the app to complete a short questionnaire and get your calorie and macro targets.\n\n<i>Fit AI is a fitness assistant, not a substitute for a doctor.</i>`,
  noWebApp: () => "The Mini App is not published yet (WEB_APP_URL is empty or not https).",
  app: () => "Open the app:",
  food: () => "Send a food photo or a voice message (“200 g buckwheat and chicken breast”) — I'll recognize it and prepare an entry. The food diary is in the app:",
  reminders: () =>
    "🔔 Reminders are set up in the app: morning motivation, workouts at your time, an evening nutrition check and weigh-ins. Pick times, quiet hours or turn any of them off.",
  workout: () => "🏋️ Your training program is in the app: built from your profile, equipment and limitations. Log workouts with a rest timer, records and history.",
  coach: () => "The AI coach is in the app: ask about nutrition, training or recovery.",
  settings: () => "Profile, targets and notifications settings are in the app:",
  help: () =>
    "<b>Commands</b>\n/start — sign up\n/app — open the app\n/food — nutrition\n/workout — workouts\n/reminders — reminders\n/progress — my progress\n/coach — AI coach\n/settings — settings\n/help — help",
  needOnboarding: () => "Please complete the questionnaire in the app first.",
  photoPurpose: () => "What's in the photo?",
  photoFood: () => "🍽 Food",
  photoBody: () => "🧍 Body progress photo",
  photoOther: () => "Other",
  recognizing: () => "Recognizing… this takes a few seconds.",
  recognized: ({ r }) => {
    if (!r) return "";
    if (!r.items.length) return `Could not recognize food${r.note ? `: ${r.note}` : "."} Add the meal in the app:`;
    const lines = [r.isDevStub ? "Draft (test mode, AI is not real):" : "Draft — check the grams before saving:"];
    for (const i of r.items) {
      lines.push(`• ${i.name} — ${i.grams} g${i.nutrients ? ` · ${i.isApproximate ? "≈" : ""}${kcal(i.nutrients.kcal)} kcal` : " · no data"}`);
    }
    lines.push(`Total ≈ ${kcal(r.totals.kcal)} kcal · P ${kcal(r.totals.proteinG)} / F ${kcal(r.totals.fatG)} / C ${kcal(r.totals.carbsG)} g`);
    lines.push("", "Nothing is logged until you confirm. Photos and audio are not stored.");
    return lines.join("\n");
  },
  reviewButton: () => "✅ Review and save",
  aiConsentNeeded: () => "To recognize food, allow AI processing: open the app and tap “Photo” in Nutrition.",
  aiNotConfigured: () => "Food recognition is not connected yet. Add the meal manually in the app:",
  aiLimit: () => "Daily recognition limit reached. It resets tomorrow.",
  voiceUnavailable: () => "Voice input is not connected yet. Send a food photo or describe the meal in the app:",
  aiFailed: () => "Could not recognize it. Try again or add the meal manually:",
  needStart: () => "Please press /start first.",
  fileTooBig: () => "The file is too large. Send a smaller photo or a voice message under 2 minutes.",
  photoBodyPrivate: () => "Progress photos are uploaded only in the private section of the app after separate consent (stage 4). This photo was not saved.",
  photoOtherReply: () => "Got it. The photo was not saved.",
  textFallback: () => "To log food, send a photo or a voice message. Commands — /help. The app:",
};

export function t(locale: BotLocale, key: string, params: Params = {}): string {
  const dict = locale === "ru" ? ru : en;
  const fn = dict[key] ?? ru[key];
  return fn ? fn(params) : key;
}
