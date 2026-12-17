import { AI_USAGE_KINDS, type AiStatusDto, type AiUsageKind } from "@form/shared";
import type { AppConfig } from "../config.js";
import type { Db } from "../db.js";
import type { AiService } from "../lib/ai/index.js";
import type { AiUsageInfo } from "../lib/ai/provider.js";
import { AppError } from "../lib/errors.js";
import { effectiveAiLimit } from "./app-settings.js";
import { todayFor, toDbDate } from "./time.js";

/** Действующий дневной лимит (с учётом настроек из админ-панели). */
export async function dailyLimit(db: Db, config: AppConfig, kind: AiUsageKind): Promise<number> {
  return effectiveAiLimit(db, config, kind);
}

async function userToday(db: Db, userId: string): Promise<string> {
  const u = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { timeZone: true } });
  return todayFor(u.timeZone);
}

export async function usedToday(db: Db, userId: string): Promise<Record<AiUsageKind, number>> {
  const day = toDbDate(await userToday(db, userId));
  const rows = await db.aiUsage.groupBy({ by: ["kind"], where: { userId, localDate: day }, _count: { _all: true } });
  const out = Object.fromEntries(AI_USAGE_KINDS.map((k) => [k, 0])) as Record<AiUsageKind, number>;
  for (const r of rows) out[r.kind as AiUsageKind] = r._count._all;
  return out;
}

/**
 * Согласие на ИИ действует только для того поставщика, для которого оно дано (версия = набор поставщиков).
 * Сменился поставщик — пользователь увидит новый текст согласия и подтвердит заново.
 */
export async function hasAiConsent(db: Db, userId: string, ai: AiService): Promise<boolean> {
  const last = await db.consent.findFirst({ where: { userId, type: "ai_processing" }, orderBy: { createdAt: "desc" } });
  return Boolean(last?.granted && last.version === ai.consentVersion);
}

export async function aiStatus(db: Db, config: AppConfig, ai: AiService | null, userId: string): Promise<AiStatusDto> {
  const used = await usedToday(db, userId);
  const limits = {} as AiStatusDto["limits"];
  for (const k of AI_USAGE_KINDS) limits[k] = { used: used[k], limit: await dailyLimit(db, config, k) };
  return {
    enabled: ai !== null,
    provider: ai?.name ?? null,
    voiceEnabled: Boolean(ai?.transcriber),
    processors: ai?.processors ?? [],
    dataUsedForTraining: ai?.dataUsedForTraining ?? false,
    consentVersion: ai?.consentVersion ?? null,
    consentGiven: ai ? await hasAiConsent(db, userId, ai) : false,
    limits,
  };
}

/**
 * Проверки перед обращением к ИИ: подключён ли ИИ, дал ли пользователь согласие на передачу
 * данных поставщику ИИ, не исчерпан ли дневной лимит. Возвращает поставщика.
 */
export async function requireAi(db: Db, config: AppConfig, ai: AiService | null, userId: string, kind: AiUsageKind): Promise<AiService> {
  if (!ai) throw new AppError(503, "ai_not_configured", "ИИ пока не подключён");
  if (kind === "transcription" && !ai.transcriber) throw new AppError(503, "ai_voice_unavailable", "Голосовой ввод пока не подключён");
  if (!(await hasAiConsent(db, userId, ai))) {
    throw new AppError(403, "ai_consent_required", "Нужно согласие на обработку данных ИИ");
  }
  const used = (await usedToday(db, userId))[kind];
  const limit = await dailyLimit(db, config, kind);
  if (used >= limit) throw new AppError(429, "ai_limit_reached", "Дневной лимит обращений к ИИ исчерпан. Он обновится завтра.", { limit });
  return ai;
}

export async function recordUsage(db: Db, userId: string, kind: AiUsageKind, provider: string, usage: AiUsageInfo): Promise<void> {
  await db.aiUsage.create({
    data: {
      userId,
      kind,
      provider,
      model: usage.model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      audioSeconds: usage.audioSeconds ?? null,
      localDate: toDbDate(await userToday(db, userId)),
    },
  });
}
