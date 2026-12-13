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

export interface FormApi {
  registerUser(user: TgUserPayload): Promise<{ id: string }>;
  summary(telegramId: number): Promise<BotSummary | null>;
}

export function createApiClient(baseUrl: string, token: string): FormApi {
  const call = async <T>(path: string, init?: RequestInit): Promise<{ status: number; body: T | null }> => {
    const res = await fetch(new URL(path, baseUrl), {
      ...init,
      headers: { "content-type": "application/json", "x-internal-token": token, ...(init?.headers ?? {}) },
      signal: AbortSignal.timeout(10_000),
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
  };
}
