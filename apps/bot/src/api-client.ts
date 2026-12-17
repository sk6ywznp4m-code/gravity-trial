import type { RecognitionDto } from "@form/shared";

/** Клиент внутреннего API. Бот не ходит в БД напрямую — единый backend для всех клиентов. */
export interface TgUserPayload {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

export interface BotSummary {
  streakDays: number;
  onboardingCompleted: boolean;
  nutrition: {
    eaten: { kcal: number; proteinG: number; fatG: number; carbsG: number };
    target: { kcal: number; proteinG: number; fatG: number; carbsG: number } | null;
  };
  weight: { value: number | null; change: number | null; date: string | null };
}

export type RecognizeMedia =
  | { photo: { image: string; hint?: string | null } }
  | { voice: { audio: string; mimeType: string } };

/** Результат распознавания: черновик или код ошибки API (ai_consent_required, ai_limit_reached…). */
export type RecognizeResult = { ok: true; recognition: RecognitionDto } | { ok: false; code: string };

/** Напоминание к отправке: текст и кнопка собраны API (packages/shared). */
export interface DueReminder {
  deliveryId: string;
  telegramId: number;
  type: string;
  text: string;
  buttonText: string;
  route: string;
}

export interface FormApi {
  registerUser(user: TgUserPayload): Promise<{ id: string }>;
  summary(telegramId: number): Promise<BotSummary | null>;
  recognize(telegramId: number, media: RecognizeMedia): Promise<RecognizeResult>;
  /** Напоминания, которые пора отправить (каждое выдаётся один раз). */
  dueReminders(): Promise<DueReminder[]>;
  reportReminder(deliveryId: string, result: "sent" | "failed" | "blocked", error?: string): Promise<void>;
}

export function createApiClient(baseUrl: string, token: string): FormApi {
  const call = async <T>(path: string, init?: RequestInit, timeoutMs = 10_000): Promise<{ status: number; body: T | null }> => {
    const res = await fetch(new URL(path, baseUrl), {
      ...init,
      headers: { "content-type": "application/json", "x-internal-token": token, ...(init?.headers ?? {}) },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = res.status === 204 ? null : ((await res.json().catch(() => null)) as T | null);
    return { status: res.status, body };
  };
  return {
    async registerUser(user) {
      const r = await call<{ id: string }>("/v1/internal/bot/users", { method: "POST", body: JSON.stringify({ user }) });
      if (r.status !== 200 || !r.body) throw new Error(`registerUser failed: ${r.status}`);
      return r.body;
    },
    async summary(telegramId) {
      const r = await call<BotSummary>(`/v1/internal/bot/users/${telegramId}/summary`);
      if (r.status === 404) return null;
      if (r.status !== 200 || !r.body) throw new Error(`summary failed: ${r.status}`);
      return r.body;
    },
    async recognize(telegramId, media) {
      // ИИ может отвечать дольше обычного запроса (голос = расшифровка + разбор).
      const r = await call<{ recognition?: RecognitionDto; error?: { code?: string } }>(
        "/v1/internal/bot/recognitions",
        { method: "POST", body: JSON.stringify({ telegramId, ...media }) },
        110_000,
      );
      if (r.status === 200 && r.body?.recognition) return { ok: true, recognition: r.body.recognition };
      return { ok: false, code: r.body?.error?.code ?? `http_${r.status}` };
    },
    async dueReminders() {
      const r = await call<{ items: DueReminder[] }>("/v1/internal/bot/reminders/due", { method: "POST", body: "{}" }, 30_000);
      if (r.status !== 200 || !r.body) throw new Error(`dueReminders failed: ${r.status}`);
      return r.body.items;
    },
    async reportReminder(deliveryId, result, error) {
      const r = await call(`/v1/internal/bot/reminders/${deliveryId}/result`, { method: "POST", body: JSON.stringify({ result, error: error?.slice(0, 300) }) });
      if (r.status !== 204) throw new Error(`reportReminder failed: ${r.status}`);
    },
  };
}
