import { buildBodyAssessment, type BodyAssessmentDto, type BodyPhotoInput } from "@form/shared";
import type { Db } from "../db.js";
import type { AiService } from "../lib/ai/index.js";
import type { AiUsageInfo, Locale } from "../lib/ai/provider.js";
import { AppError } from "../lib/errors.js";
import { currentAge } from "./nutrition-targets.js";
import { hasConsent } from "./users.js";

/**
 * Оценка телосложения по фото. Фото передаётся поставщику ИИ и нигде не сохраняется
 * (ни в БД, ни в журнале). ИИ даёт только визуальную оценку; категории, состав тела
 * и предупреждения считает код. Результат — черновик: в замеры попадает только по кнопке пользователя.
 */
export async function assessBodyPhoto(
  db: Db,
  ai: AiService,
  userId: string,
  input: BodyPhotoInput,
  locale: Locale,
): Promise<{ assessment: BodyAssessmentDto; usage: AiUsageInfo }> {
  if (!(await hasConsent(db, userId, "body_photos"))) {
    throw new AppError(403, "body_photos_consent_required", "Нужно согласие на обработку фотографий тела");
  }
  const profile = await db.userProfile.findUnique({ where: { userId }, select: { sex: true, heightCm: true, ageYears: true, ageRecordedAt: true } });
  const weight = await db.bodyMeasurement.findFirst({
    where: { userId, weightKg: { not: null } },
    orderBy: [{ localDate: "desc" }, { measuredAt: "desc" }],
    select: { weightKg: true },
  });
  const context = {
    sex: profile?.sex ?? null,
    age: profile ? currentAge(profile.ageYears, profile.ageRecordedAt) : null,
    heightCm: profile?.heightCm ?? null,
    weightKg: weight?.weightKg ?? null,
  };
  const { result, usage } = await ai.assessBody({ imageDataUrl: input.image, view: input.view, context, locale });
  return { assessment: buildBodyAssessment(result, { sex: context.sex, weightKg: context.weightKg, heightCm: context.heightCm }), usage };
}
