import { AI_USAGE_KINDS, type AiStatusDto, type AiUsageKind } from "@form/shared";
import type { AppConfig } from "../config.js";
import type { Db } from "../db.js";
import type { AiProvider } from "../lib/ai/index.js";
import type { AiUsageInfo } from "../lib/ai/provider.js";
import { AppError } from "../lib/errors.js";
import { todayFor, toDbDate } from "./time.js";
import { hasConsent } from "./users.js";

export function dailyLimit(config: AppConfig, kind: AiUsageKind): number {
  return kind === "coach" ? config.AI_DAILY_LIMIT_COACH : kind === "recognition" ? config.AI_DAILY_LIMIT_RECOGNITION : config.AI_DAILY_LIMIT_TRANSCRIPTION;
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

export async function aiStatus(db: Db, config: AppConfig, ai: AiProvider | null, userId: string): Promise<AiStatusDto> {
  const used = await usedToday(db, userId);
  return {
    enabled: ai !== null,
    provider: ai?.name ?? null,
    consentGiven: await hasConsent(db, userId, "ai_processing"),
    limits: Object.fromEntries(AI_USAGE_KINDS.map((k) => [k, { used: used[k], limit: dailyLimit(config, k) }])) as AiStatusDto["limits"],
  };
}

/**
 * Проверки перед обращением к ИИ: подключён ли ИИ, дал ли пользователь согласие на передачу
 * данных поставщику ИИ, не исчерпан ли дневной лимит. Возвращает поставщика.
 */
export async function requireAi(db: Db, config: AppConfig, ai: AiProvider | null, userId: string, kind: AiUsageKind): Promise<AiProvider> {
  if (!ai) throw new AppError(503, "ai_not_configured", "ИИ пока не подключён");
  if (!(await hasConsent(db, userId, "ai_processing"))) {
    throw new AppError(403, "ai_consent_required", "Нужно согласие на обработку данных ИИ");
  }
  const used = (await usedToday(db, userId))[kind];
  const limit = dailyLimit(config, kind);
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
