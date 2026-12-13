import { aiFoodParseSchema } from "@form/shared";
import { AppError } from "../errors.js";
import { FOOD_PARSE_JSON_SCHEMA, FOOD_PARSE_SYSTEM_PROMPT, type AiProvider, type AiUsageInfo } from "./provider.js";

export interface OpenAiOptions {
  apiKey: string;
  baseUrl: string;
  model: string;
  visionModel: string;
  transcribeModel: string;
  timeoutMs: number;
  /** Для тестов: подмена fetch. */
  fetchImpl?: typeof fetch;
}

interface ChatCompletion {
  choices?: { message?: { content?: string | null; refusal?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

/** Перевод ошибок поставщика в понятные коды API (без утечки деталей ключа и запроса). */
function providerError(status: number): AppError {
  if (status === 429) return new AppError(503, "ai_busy", "ИИ сейчас перегружен или исчерпан лимит поставщика. Попробуйте позже.");
  if (status === 401 || status === 403) return new AppError(503, "ai_not_configured", "Ключ ИИ недействителен. Обратитесь к администратору.");
  if (status === 400) return new AppError(422, "ai_rejected", "ИИ не смог обработать запрос. Попробуйте другое фото или описание.");
  return new AppError(502, "ai_error", "ИИ временно недоступен. Попробуйте позже.");
}

export function createOpenAiProvider(opts: OpenAiOptions): AiProvider {
  const doFetch = opts.fetchImpl ?? fetch;
  const url = (p: string) => `${opts.baseUrl.replace(/\/$/, "")}${p}`;

  async function request<T>(path: string, init: RequestInit): Promise<T> {
    let res: Response;
    try {
      res = await doFetch(url(path), {
        ...init,
        headers: { authorization: `Bearer ${opts.apiKey}`, ...(init.headers ?? {}) },
        signal: AbortSignal.timeout(opts.timeoutMs),
      });
    } catch {
      throw new AppError(504, "ai_timeout", "ИИ не ответил вовремя. Попробуйте ещё раз.");
    }
    if (!res.ok) throw providerError(res.status);
    return (await res.json()) as T;
  }

  const usageOf = (model: string, c: ChatCompletion): AiUsageInfo => ({
    model,
    inputTokens: c.usage?.prompt_tokens ?? 0,
    outputTokens: c.usage?.completion_tokens ?? 0,
  });

  return {
    name: "openai",

    async parseFood({ text, imageDataUrl, locale }) {
      const model = imageDataUrl ? opts.visionModel : opts.model;
      const userContent: unknown[] = [];
      const lang = locale === "en" ? "Язык пользователя: английский (note — по-английски)." : "Язык пользователя: русский.";
      userContent.push({ type: "text", text: `${lang}\n${text ? `Описание пользователя: ${text}` : "Определи еду на фото."}` });
      if (imageDataUrl) userContent.push({ type: "image_url", image_url: { url: imageDataUrl, detail: "auto" } });

      const c = await request<ChatCompletion>("/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          messages: [
            { role: "system", content: FOOD_PARSE_SYSTEM_PROMPT },
            { role: "user", content: userContent },
          ],
          response_format: { type: "json_schema", json_schema: { name: "food_parse", strict: true, schema: FOOD_PARSE_JSON_SCHEMA } },
        }),
      });
      const msg = c.choices?.[0]?.message;
      if (msg?.refusal) throw new AppError(422, "ai_rejected", "ИИ отказался обрабатывать этот запрос.");
      let parsed: unknown;
      try {
        parsed = JSON.parse(msg?.content ?? "");
      } catch {
        throw new AppError(502, "ai_bad_response", "ИИ вернул некорректный ответ. Попробуйте ещё раз.");
      }
      const r = aiFoodParseSchema.safeParse(parsed);
      if (!r.success) throw new AppError(502, "ai_bad_response", "ИИ вернул некорректный ответ. Попробуйте ещё раз.");
      return { result: r.data, usage: usageOf(model, c) };
    },

    async chat({ system, messages }) {
      const c = await request<ChatCompletion>("/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: opts.model,
          temperature: 0.5,
          max_tokens: 900,
          messages: [{ role: "system", content: system }, ...messages],
        }),
      });
      const text = c.choices?.[0]?.message?.content?.trim();
      if (!text) throw new AppError(502, "ai_bad_response", "ИИ вернул пустой ответ. Попробуйте ещё раз.");
      return { text, usage: usageOf(opts.model, c) };
    },

    async transcribe({ audio, mimeType, locale }) {
      const ext = mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") || mimeType.includes("m4a") || mimeType.includes("aac") ? "m4a" : mimeType.includes("mpeg") ? "mp3" : mimeType.includes("wav") ? "wav" : "webm";
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(audio)], { type: mimeType }), `voice.${ext}`);
      form.append("model", opts.transcribeModel);
      form.append("language", locale);
      form.append("response_format", "json");
      const r = await request<{ text?: string; duration?: number }>("/audio/transcriptions", { method: "POST", body: form });
      const text = r.text?.trim();
      if (!text) throw new AppError(422, "ai_empty_audio", "Не удалось разобрать речь. Попробуйте записать ещё раз.");
      return { text, usage: { model: opts.transcribeModel, inputTokens: 0, outputTokens: 0, audioSeconds: r.duration ?? null } };
    },
  };
}
