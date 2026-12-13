/**
 * ШАБЛОНЫ юридических документов. Не являются юридически проверенными текстами.
 * Перед коммерческим запуском должны пройти проверку юристом с учётом применимого
 * законодательства (включая GDPR для пользователей из ЕС и 152-ФЗ для РФ).
 * Полные версии: docs/legal/*.md
 */
export const LEGAL_DOCS = {
  ru: {
    terms: `ЧЕРНОВИК — требует юридической проверки.

1. FORM AI — сервис-помощник для фитнеса и питания. Он не является медицинским изделием, не ставит диагнозы и не заменяет консультацию врача.
2. Сервис предназначен для совершеннолетних пользователей (18+).
3. Рекомендации по питанию и тренировкам носят общий информационный характер. При заболеваниях, травмах, беременности обратитесь к специалисту.
4. Пользователь отвечает за достоверность введённых данных.
5. Оценки калорийности (особенно по фото и описаниям) приблизительны.
6. Пользователь может в любой момент экспортировать или удалить свои данные в настройках.`,
    privacy: `ЧЕРНОВИК — требует юридической проверки.

Какие данные мы обрабатываем: данные Telegram-профиля (id, имя, username, язык), анкету (возраст, пол, рост, вес, цели, активность), записи питания и замеры. Данные о здоровье (травмы, ограничения) — только с отдельного согласия.

Зачем: расчёт нормы питания, ведение дневника, персонализация рекомендаций.

Где хранятся: в базе данных сервиса; фотографии (в будущих версиях) — в приватном хранилище с временными ссылками.

Кому передаются: не продаются третьим лицам. Для функций ИИ (будущие версии) данные могут передаваться поставщику модели в минимально необходимом объёме — об этом будет отдельное уведомление.

Ваши права: доступ, экспорт, исправление, отзыв согласий, удаление аккаунта — в разделе «Настройки».`,
  },
  en: {
    terms: `DRAFT — requires legal review.

1. FORM AI is a fitness and nutrition assistant. It is not a medical device, does not diagnose and does not replace a doctor.
2. The service is intended for adults (18+).
3. Nutrition and training recommendations are general information. With medical conditions, injuries or pregnancy consult a specialist.
4. Users are responsible for the accuracy of the data they enter.
5. Calorie estimates (especially from photos and descriptions) are approximate.
6. You can export or delete your data at any time in Settings.`,
    privacy: `DRAFT — requires legal review.

Data we process: Telegram profile data (id, name, username, language), questionnaire (age, sex, height, weight, goals, activity), food logs and measurements. Health data (injuries, limitations) — only with separate consent.

Purpose: calculating nutrition targets, keeping the diary, personalising recommendations.

Storage: the service database; photos (future versions) in private storage with temporary links.

Sharing: never sold. For AI features (future versions) minimal data may be sent to the model provider — you will be notified separately.

Your rights: access, export, correction, withdrawal of consent and account deletion — in Settings.`,
  },
} as const;
