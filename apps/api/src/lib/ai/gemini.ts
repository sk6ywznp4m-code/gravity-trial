import { AppError } from "../errors.js";
import { aiBadResponse, aiTimeoutError } from "./openai.js";
import {
  BODY_ASSESS_JSON_SCHEMA,
  BODY_ASSESS_SYSTEM_PROMPT,
  bodyAssessUserText,
  parseBodyJson,
  FOOD_PARSE_JSON_SCHEMA,
  FOOD_PARSE_SYSTEM_PROMPT,
  foodParseUserText,
  parseFoodJson,
  transcribePrompt,
  withoutNullableTypes,
  type AiProvider,
  type AiUsageInfo,
} from "./provider.js";

/**
 * Google Gemini (Gemini API, ключ из Google AI Studio). Один поставщик умеет всё: фото, текст, чат и голос.
 * REST: POST {baseUrl}/models/{model}:generateContent, ключ в заголовке x-goog-api-key.
 */
export interface GeminiOptions {
  apiKey: string;
  baseUrl: string;
  model: string;
  /** Запасные модели: если основная не отвечает, перегружена или исчерпан её лимит — пробуем следующую. */
  fallbackModels?: string[];
  /** Модель для расшифровки голоса (обычно та же). */
  transcribeModel: string;
  timeoutMs: number;
  /** Сколько ждать одну модель, если есть запасные (по умолчанию 20 с). */
  attemptTimeoutMs?: number;
  /** Для тестов: подмена fetch. */
  fetchImpl?: typeof fetch;
}

type Part = { text: string } | { inlineData: { mimeType: string; data: string } };

interface GenerateResponse {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
}

interface GeminiErrorBody {
  error?: { code?: number; status?: string; message?: string; details?: { reason?: string }[] };
}

/** Схема ответа для Gemini: без типов-массивов ["string","null"]. */
export const GEMINI_FOOD_SCHEMA = withoutNullableTypes(FOOD_PARSE_JSON_SCHEMA);
const GEMINI_BODY_SCHEMA = withoutNullableTypes(BODY_ASSESS_JSON_SCHEMA);

const BLOCKED = new Set(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION", "IMAGE_SAFETY", "LANGUAGE"]);

function geminiError(status: number, body: GeminiErrorBody | null): AppError {
  const e = body?.error;
  const detail = `gemini HTTP ${status} ${e?.status ?? ""} ${e?.message ?? ""}`.trim();
  const reasons = (e?.details ?? []).map((d) => d.reason ?? "");
  // Неверный ключ Gemini возвращает 400 с причиной API_KEY_INVALID.
  if (status === 401 || status === 403 || reasons.some((r) => r.startsWith("API_KEY"))) {
    return new AppError(503, "ai_not_configured", "Ключ ИИ недействителен. Обратитесь к администратору.").withInternalDetail(detail);
  }
  if (status === 429) return new AppError(503, "ai_busy", "ИИ сейчас перегружен или исчерпан лимит поставщика. Попробуйте позже.").withInternalDetail(detail);
  if (status === 400 && e?.status === "FAILED_PRECONDITION") {
    // Например, сервер в регионе, где бесплатный Gemini API недоступен.
    return new AppError(503, "ai_not_configured", "ИИ недоступен в этой конфигурации. Обратитесь к администратору.").withInternalDetail(detail);
  }
  if (status === 400) return new AppError(422, "ai_rejected", "ИИ не смог обработать запрос. Попробуйте другое фото или описание.").withInternalDetail(detail);
  return new AppError(502, "ai_error", "ИИ временно недоступен. Попробуйте позже.").withInternalDetail(detail);
}

function rejected(reason: string): AppError {
  return new AppError(422, "ai_rejected", "ИИ отказался обрабатывать этот запрос.").withInternalDetail(`gemini blocked: ${reason}`);
}

function dataUrlToPart(dataUrl: string): Part {
  const m = /^data:([^;,]+);base64,(.*)$/s.exec(dataUrl);
  if (!m) throw new AppError(400, "bad_image", "Некорректное изображение");
  return { inlineData: { mimeType: m[1]!, data: m[2]! } };
}

export function createGeminiProvider(opts: GeminiOptions): AiProvider {
  const doFetch = opts.fetchImpl ?? fetch;
  const base = opts.baseUrl.replace(/\/$/, "");

  async function generate(model: string, body: Record<string, unknown>, timeoutMs: number): Promise<{ res: GenerateResponse; status: number; error: GeminiErrorBody | null }> {
    let res: Response;
    try {
      res = await doFetch(`${base}/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": opts.apiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      const why = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError") ? `no response in ${timeoutMs} ms` : `network error: ${String(e)}`;
      throw aiTimeoutError().withInternalDetail(`gemini ${model}: ${why}`);
    }
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      if (res.ok) throw aiBadResponse().withInternalDetail(`gemini ${model}: response body is not JSON`);
    }
    if (!res.ok) return { res: {}, status: res.status, error: json as GeminiErrorBody | null };
    return { res: json as GenerateResponse, status: res.status, error: null };
  }

  /**
   * Одна модель: если она не принимает расширенные настройки (схему ответа, уровень «размышлений»)
   * и отвечает 400 — повторяем один раз с базовыми настройками.
   */
  async function generateOne(model: string, full: Record<string, unknown>, basic: Record<string, unknown>, timeoutMs: number): Promise<GenerateResponse> {
    let r = await generate(model, full, timeoutMs);
    if (r.status === 400 && r.error?.error?.status === "INVALID_ARGUMENT" && !(r.error.error.details ?? []).some((d) => d.reason?.startsWith("API_KEY"))) {
      r = await generate(model, basic, timeoutMs);
    }
    if (r.error || r.status >= 400) throw geminiError(r.status, r.error).withInternalDetail(`gemini ${model}: HTTP ${r.status} ${r.error?.error?.status ?? ""} ${r.error?.error?.message ?? ""}`);
    return r.res;
  }

  // Модель, которая ответила последней, пробуется первой ещё 10 минут (чтобы не ждать зависшую каждый раз).
  let preferred: { model: string; until: number } | null = null;
  const RETRYABLE = new Set(["ai_timeout", "ai_busy", "ai_error"]);

  /** Цепочка моделей: основная → запасные. Переход — при таймауте, перегрузке/лимите (429) и ошибках сервера. */
  async function generateWithFallback(
    primary: string,
    full: (model: string) => Record<string, unknown>,
    basic: Record<string, unknown>,
  ): Promise<{ res: GenerateResponse; model: string }> {
    let chain = [...new Set([primary, ...(opts.fallbackModels ?? [])].filter(Boolean))];
    if (preferred && preferred.until > Date.now() && chain.includes(preferred.model)) chain = [preferred.model, ...chain.filter((m) => m !== preferred!.model)];
    const perAttempt = chain.length > 1 ? Math.min(opts.timeoutMs, opts.attemptTimeoutMs ?? 20_000) : opts.timeoutMs;
    const failures: string[] = [];
    for (const [i, model] of chain.entries()) {
      try {
        const res = await generateOne(model, full(model), basic, perAttempt);
        preferred = model === primary ? null : { model, until: Date.now() + 10 * 60_000 };
        return { res, model };
      } catch (e) {
        if (!(e instanceof AppError) || !RETRYABLE.has(e.code) || i === chain.length - 1) {
          if (e instanceof AppError && failures.length) e.withInternalDetail(`${failures.join("; ")}; ${e.internalDetail ?? ""}`);
          throw e;
        }
        failures.push(e.internalDetail ?? `${model}: ${e.code}`);
      }
    }
    throw aiBadResponse();
  }

  function textOf(res: GenerateResponse): string {
    if (res.promptFeedback?.blockReason) throw rejected(res.promptFeedback.blockReason);
    const c = res.candidates?.[0];
    if (!c) throw aiBadResponse().withInternalDetail("gemini: no candidates");
    if (c.finishReason && BLOCKED.has(c.finishReason)) throw rejected(c.finishReason);
    return (c.content?.parts ?? [])
      .filter((p) => !p.thought && typeof p.text === "string")
      .map((p) => p.text)
      .join("")
      .trim();
  }

  const usageOf = (model: string, res: GenerateResponse): AiUsageInfo => ({
    model,
    inputTokens: res.usageMetadata?.promptTokenCount ?? 0,
    outputTokens: (res.usageMetadata?.candidatesTokenCount ?? 0) + (res.usageMetadata?.thoughtsTokenCount ?? 0),
  });

  /** Минимум «размышлений» для скорости: у моделей 2.x — бюджет 0, у новых — уровень LOW. */
  const thinking = (model: string) =>
    /^gemini-2\.\d+-flash/.test(model) ? { thinkingConfig: { thinkingBudget: 0 } } : { thinkingConfig: { thinkingLevel: "LOW" } };

  return {
    name: "gemini",

    async parseFood({ text, imageDataUrl, locale }) {
      const parts: Part[] = [{ text: foodParseUserText(text, locale) }];
      if (imageDataUrl) parts.push(dataUrlToPart(imageDataUrl));
      const common = {
        systemInstruction: { parts: [{ text: FOOD_PARSE_SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts }],
      };
      const { res, model } = await generateWithFallback(
        opts.model,
        (m) => ({ ...common, generationConfig: { responseMimeType: "application/json", responseJsonSchema: GEMINI_FOOD_SCHEMA, temperature: 0.2, maxOutputTokens: 4096, ...thinking(m) } }),
        { ...common, generationConfig: { responseMimeType: "application/json", temperature: 0.2 } },
      );
      if (res.candidates?.[0]?.finishReason === "MAX_TOKENS") throw aiBadResponse().withInternalDetail(`gemini ${model}: MAX_TOKENS`);
      try {
        return { result: parseFoodJson(textOf(res), aiBadResponse), usage: usageOf(model, res) };
      } catch (e) {
        if (e instanceof AppError) e.withInternalDetail(`gemini ${model} (finish ${res.candidates?.[0]?.finishReason ?? "?"}): ${e.internalDetail ?? e.code}`);
        throw e;
      }
    },

    async assessBody(input) {
      const common = {
        systemInstruction: { parts: [{ text: BODY_ASSESS_SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: bodyAssessUserText(input) }, dataUrlToPart(input.imageDataUrl)] }],
      };
      const { res, model } = await generateWithFallback(
        opts.model,
        (m) => ({ ...common, generationConfig: { responseMimeType: "application/json", responseJsonSchema: GEMINI_BODY_SCHEMA, temperature: 0.2, maxOutputTokens: 2048, ...thinking(m) } }),
        { ...common, generationConfig: { responseMimeType: "application/json", temperature: 0.2 } },
      );
      if (res.candidates?.[0]?.finishReason === "MAX_TOKENS") throw aiBadResponse().withInternalDetail(`gemini ${model}: MAX_TOKENS`);
      return { result: parseBodyJson(textOf(res), aiBadResponse), usage: usageOf(model, res) };
    },

    async chat({ system, messages }) {
      const common = {
        systemInstruction: { parts: [{ text: system }] },
        contents: messages.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
      };
      const { res, model } = await generateWithFallback(
        opts.model,
        (m) => ({ ...common, generationConfig: { temperature: 0.5, maxOutputTokens: 4096, ...thinking(m) } }),
        { ...common, generationConfig: { temperature: 0.5 } },
      );
      const text = textOf(res);
      if (!text) throw new AppError(502, "ai_bad_response", "ИИ вернул пустой ответ. Попробуйте ещё раз.");
      return { text, usage: usageOf(model, res) };
    },

    async transcribe({ audio, mimeType, locale }) {
      const common = {
        contents: [
          {
            role: "user",
            parts: [{ text: transcribePrompt(locale) }, { inlineData: { mimeType: mimeType.split(";")[0]!, data: audio.toString("base64") } }],
          },
        ],
      };
      const { res, model } = await generateWithFallback(
        opts.transcribeModel,
        (m) => ({ ...common, generationConfig: { temperature: 0, maxOutputTokens: 1024, ...thinking(m) } }),
        { ...common, generationConfig: { temperature: 0 } },
      );
      const text = textOf(res).replace(/^["«]|["»]$/g, "").trim();
      if (!text) throw new AppError(422, "ai_empty_audio", "Не удалось разобрать речь. Попробуйте записать ещё раз.");
      return { text, usage: usageOf(model, res) };
    },
  };
}

/**
 * Самопроверка при запуске (для журнала): доступна ли модель и сколько занимает короткий ответ.
 * Ключ в журнал не попадает. Тратит один короткий запрос из лимита.
 */
export async function geminiSelfTest(opts: Pick<GeminiOptions, "apiKey" | "baseUrl" | "model" | "fetchImpl"> & { probeModels: string[] }): Promise<Record<string, unknown>> {
  const doFetch = opts.fetchImpl ?? fetch;
  const base = opts.baseUrl.replace(/\/$/, "");
  const headers = { "content-type": "application/json", "x-goog-api-key": opts.apiKey };
  const out: Record<string, unknown> = { model: opts.model };
  const timed = async (label: string, url: string, init: RequestInit): Promise<unknown> => {
    const t0 = Date.now();
    try {
      const res = await doFetch(url, { ...init, headers, signal: AbortSignal.timeout(30_000) });
      const text = await res.text();
      out[label] = { status: res.status, ms: Date.now() - t0, body: res.ok ? undefined : text.slice(0, 300) };
      return res.ok ? (JSON.parse(text) as unknown) : null;
    } catch (e) {
      out[label] = { error: String(e).slice(0, 200), ms: Date.now() - t0 };
      return null;
    }
  };
  const list = (await timed("listModels", `${base}/models?pageSize=200`, { method: "GET" })) as { models?: { name?: string; supportedGenerationMethods?: string[] }[] } | null;
  if (list?.models) {
    const names = list.models.filter((m) => m.supportedGenerationMethods?.includes("generateContent")).map((m) => (m.name ?? "").replace(/^models\//, ""));
    out.modelFound = names.includes(opts.model);
    out.flashModels = names.filter((n) => n.includes("flash")).slice(0, 25);
  }
  // Короткий запрос к каждой модели параллельно: видно, какие отвечают и как быстро.
  const probes: Record<string, unknown> = {};
  await Promise.all(
    [...new Set(opts.probeModels)].map(async (model) => {
      const t0 = Date.now();
      try {
        const res = await doFetch(`${base}/models/${encodeURIComponent(model)}:generateContent`, {
          method: "POST",
          headers,
          body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "Ответь одним словом: ок" }] }], generationConfig: { maxOutputTokens: 256 } }),
          signal: AbortSignal.timeout(25_000),
        });
        const text = await res.text();
        probes[model] = { status: res.status, ms: Date.now() - t0, ...(res.ok ? {} : { body: text.slice(0, 200) }) };
      } catch (e) {
        probes[model] = { error: String(e).slice(0, 100), ms: Date.now() - t0 };
      }
    }),
  );
  out.probes = probes;
  return out;
}
