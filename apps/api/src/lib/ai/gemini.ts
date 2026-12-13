import { AppError } from "../errors.js";
import { aiBadResponse, aiTimeoutError } from "./openai.js";
import {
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
  /** Модель для расшифровки голоса (обычно та же). */
  transcribeModel: string;
  timeoutMs: number;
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

  async function generate(model: string, body: Record<string, unknown>): Promise<{ res: GenerateResponse; status: number; error: GeminiErrorBody | null }> {
    let res: Response;
    try {
      res = await doFetch(`${base}/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": opts.apiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(opts.timeoutMs),
      });
    } catch (e) {
      const why = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError") ? `no response in ${opts.timeoutMs} ms` : `network error: ${String(e)}`;
      throw aiTimeoutError().withInternalDetail(`gemini ${model}: ${why}`);
    }
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      if (res.ok) throw aiBadResponse();
    }
    if (!res.ok) return { res: {}, status: res.status, error: json as GeminiErrorBody | null };
    return { res: json as GenerateResponse, status: res.status, error: null };
  }

  /**
   * Запрос с запасным вариантом: если модель не принимает расширенные настройки (схему ответа,
   * уровень «размышлений») и отвечает 400 — повторяем один раз с базовыми настройками.
   */
  async function generateWithFallback(model: string, full: Record<string, unknown>, basic: Record<string, unknown>): Promise<GenerateResponse> {
    let r = await generate(model, full);
    if (r.status === 400 && r.error?.error?.status === "INVALID_ARGUMENT" && !(r.error.error.details ?? []).some((d) => d.reason?.startsWith("API_KEY"))) {
      r = await generate(model, basic);
    }
    if (r.error || r.status >= 400) throw geminiError(r.status, r.error);
    return r.res;
  }

  function textOf(res: GenerateResponse): string {
    if (res.promptFeedback?.blockReason) throw rejected(res.promptFeedback.blockReason);
    const c = res.candidates?.[0];
    if (!c) throw aiBadResponse();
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

  const thinking = { thinkingConfig: { thinkingLevel: "LOW" } };

  return {
    name: "gemini",

    async parseFood({ text, imageDataUrl, locale }) {
      const parts: Part[] = [{ text: foodParseUserText(text, locale) }];
      if (imageDataUrl) parts.push(dataUrlToPart(imageDataUrl));
      const common = {
        systemInstruction: { parts: [{ text: FOOD_PARSE_SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts }],
      };
      const res = await generateWithFallback(
        opts.model,
        { ...common, generationConfig: { responseMimeType: "application/json", responseJsonSchema: GEMINI_FOOD_SCHEMA, temperature: 0.2, maxOutputTokens: 4096, ...thinking } },
        { ...common, generationConfig: { responseMimeType: "application/json", temperature: 0.2 } },
      );
      if (res.candidates?.[0]?.finishReason === "MAX_TOKENS") throw aiBadResponse().withInternalDetail("gemini: MAX_TOKENS");
      return { result: parseFoodJson(textOf(res), aiBadResponse), usage: usageOf(opts.model, res) };
    },

    async chat({ system, messages }) {
      const common = {
        systemInstruction: { parts: [{ text: system }] },
        contents: messages.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
      };
      const res = await generateWithFallback(
        opts.model,
        { ...common, generationConfig: { temperature: 0.5, maxOutputTokens: 4096, ...thinking } },
        { ...common, generationConfig: { temperature: 0.5 } },
      );
      const text = textOf(res);
      if (!text) throw new AppError(502, "ai_bad_response", "ИИ вернул пустой ответ. Попробуйте ещё раз.");
      return { text, usage: usageOf(opts.model, res) };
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
      const res = await generateWithFallback(
        opts.transcribeModel,
        { ...common, generationConfig: { temperature: 0, maxOutputTokens: 1024, ...thinking } },
        { ...common, generationConfig: { temperature: 0 } },
      );
      const text = textOf(res).replace(/^["«]|["»]$/g, "").trim();
      if (!text) throw new AppError(422, "ai_empty_audio", "Не удалось разобрать речь. Попробуйте записать ещё раз.");
      return { text, usage: usageOf(opts.transcribeModel, res) };
    },
  };
}

/**
 * Самопроверка при запуске (для журнала): доступна ли модель и сколько занимает короткий ответ.
 * Ключ в журнал не попадает. Тратит один короткий запрос из лимита.
 */
export async function geminiSelfTest(opts: Pick<GeminiOptions, "apiKey" | "baseUrl" | "model" | "fetchImpl">): Promise<Record<string, unknown>> {
  const doFetch = opts.fetchImpl ?? fetch;
  const base = opts.baseUrl.replace(/\/$/, "");
  const headers = { "content-type": "application/json", "x-goog-api-key": opts.apiKey };
  const out: Record<string, unknown> = { model: opts.model };
  const timed = async (label: string, url: string, init: RequestInit) => {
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
  const gen = (await timed("generate", `${base}/models/${encodeURIComponent(opts.model)}:generateContent`, {
    method: "POST",
    body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "Ответь одним словом: ок" }] }], generationConfig: { maxOutputTokens: 256 } }),
  })) as GenerateResponse | null;
  if (gen) {
    out.finishReason = gen.candidates?.[0]?.finishReason;
    out.usage = gen.usageMetadata;
  }
  return out;
}
