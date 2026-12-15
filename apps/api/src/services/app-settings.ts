import { AI_USAGE_KINDS, type AdminAiLimitsInput, type AiUsageKind } from "@form/shared";
import type { AppConfig } from "../config.js";
import type { Db } from "../db.js";

/**
 * Настройки, которые администратор меняет без перезапуска. Сейчас — дневные лимиты ИИ.
 * Читаются часто (каждое обращение к ИИ), поэтому кэшируются на 30 секунд.
 */
const AI_LIMITS_KEY = "ai_limits";
const TTL_MS = 30_000;
let cache: { at: number; value: Partial<Record<AiUsageKind, number>> } | null = null;

export function envAiLimit(config: AppConfig, kind: AiUsageKind): number {
  const limits: Record<AiUsageKind, number> = {
    coach: config.AI_DAILY_LIMIT_COACH,
    recognition: config.AI_DAILY_LIMIT_RECOGNITION,
    transcription: config.AI_DAILY_LIMIT_TRANSCRIPTION,
    body: config.AI_DAILY_LIMIT_BODY,
  };
  return limits[kind];
}

export async function aiLimitOverrides(db: Db): Promise<Partial<Record<AiUsageKind, number>>> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
  const row = await db.appSetting.findUnique({ where: { key: AI_LIMITS_KEY } });
  const raw = (row?.value ?? {}) as Record<string, unknown>;
  const value: Partial<Record<AiUsageKind, number>> = {};
  for (const k of AI_USAGE_KINDS) {
    const v = raw[k];
    if (typeof v === "number" && Number.isInteger(v) && v >= 0) value[k] = v;
  }
  cache = { at: Date.now(), value };
  return value;
}

/** Действующий дневной лимит: значение из админ-панели или из переменных окружения. */
export async function effectiveAiLimit(db: Db, config: AppConfig, kind: AiUsageKind): Promise<number> {
  return (await aiLimitOverrides(db))[kind] ?? envAiLimit(config, kind);
}

export async function saveAiLimits(db: Db, adminId: string, input: AdminAiLimitsInput): Promise<void> {
  const value = Object.fromEntries(Object.entries(input).filter(([, v]) => v != null));
  await db.appSetting.upsert({
    where: { key: AI_LIMITS_KEY },
    create: { key: AI_LIMITS_KEY, value, updatedBy: adminId },
    update: { value, updatedBy: adminId },
  });
  cache = null;
}

/** Для тестов: сбросить кэш. */
export function resetAppSettingsCache(): void {
  cache = null;
}
