import { AppError } from "../errors.js";
import {
  BODY_ASSESS_JSON_SCHEMA,
  BODY_ASSESS_SYSTEM_PROMPT,
  bodyAssessUserText,
  parseBodyJson,
  FOOD_PARSE_JSON_SCHEMA,
  FOOD_PARSE_SYSTEM_PROMPT,
  foodParseUserText,
  parseFoodJson,
  type AiProvider,
  type AiTranscriber,
  type AiTranscriberName,
  type AiUsageInfo,
} from "./provider.js";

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
export function providerError(status: number): AppError {
  if (status === 429) return new AppError(503, "ai_busy", "ИИ сейчас перегружен или исчерпан лимит поставщика. Попробуйте позже.");
  if (status === 401 || status === 403) return new AppError(503, "ai_not_configured", "Ключ ИИ недействителен. Обратитесь к администратору.");
  if (status === 400) return new AppError(422, "ai_rejected", "ИИ не смог обработать запрос. Попробуйте другое фото или описание.");
  return new AppError(502, "ai_error", "ИИ временно недоступен. Попробуйте позже.");
}

export const aiTimeoutError = () => new AppError(504, "ai_timeout", "ИИ не ответил вовремя. Попробуйте ещё раз.");
export const aiBadResponse = () => new AppError(502, "ai_bad_response", "ИИ вернул некорректный ответ. Попробуйте ещё раз.");

/** Запрос к OpenAI-совместимому API (OpenAI, Groq). */
function bearerClient(opts: { apiKey: string; baseUrl: string; timeoutMs: number; fetchImpl?: typeof fetch }) {
  const doFetch = opts.fetchImpl ?? fetch;
  const url = (p: string) => `${opts.baseUrl.replace(/\/$/, "")}${p}`;
  return async function request<T>(path: string, init: RequestInit): Promise<T> {
    let res: Response;
    try {
      res = await doFetch(url(path), {
        ...init,
        headers: { authorization: `Bearer ${opts.apiKey}`, ...(init.headers ?? {}) },
        signal: AbortSignal.timeout(opts.timeoutMs),
      });
    } catch (e) {
      throw aiTimeoutError().withInternalDetail(`${opts.baseUrl} ${path}: ${String(e).slice(0, 200)}`);
    }
    if (!res.ok) throw providerError(res.status).withInternalDetail(`${opts.baseUrl} ${path}: HTTP ${res.status}`);
    try {
      return (await res.json()) as T;
    } catch {
      throw aiBadResponse();
    }
  };
}

function audioExt(mimeType: string): string {
  if (mimeType.includes("ogg")) return "ogg";
  if (mimeType.includes("mp4") || mimeType.includes("m4a") || mimeType.includes("aac")) return "m4a";
  if (mimeType.includes("mpeg")) return "mp3";
  if (mimeType.includes("wav")) return "wav";
  return "webm";
}

/** Расшифровка голоса через OpenAI-совместимый /audio/transcriptions (OpenAI Whisper или Groq). */
export function createWhisperTranscriber(opts: {
  name: Extract<AiTranscriberName, "openai" | "groq">;
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
}): AiTranscriber {
  const request = bearerClient(opts);
  return {
    name: opts.name,
    async transcribe({ audio, mimeType, locale }) {
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(audio)], { type: mimeType }), `voice.${audioExt(mimeType)}`);
      form.append("model", opts.model);
      form.append("language", locale);
      form.append("response_format", "json");
      const r = await request<{ text?: string; duration?: number }>("/audio/transcriptions", { method: "POST", body: form });
      const text = r.text?.trim();
      if (!text) throw new AppError(422, "ai_empty_audio", "Не удалось разобрать речь. Попробуйте записать ещё раз.");
      return { text, usage: { model: opts.model, inputTokens: 0, outputTokens: 0, audioSeconds: r.duration ?? null } };
    },
  };
}

export function createOpenAiProvider(opts: OpenAiOptions): AiProvider {
  const request = bearerClient(opts);
  const whisper = createWhisperTranscriber({ ...opts, name: "openai", model: opts.transcribeModel });

  const usageOf = (model: string, c: ChatCompletion): AiUsageInfo => ({
    model,
    inputTokens: c.usage?.prompt_tokens ?? 0,
    outputTokens: c.usage?.completion_tokens ?? 0,
  });

  return {
    name: "openai",

    async parseFood({ text, imageDataUrl, locale }) {
      const model = imageDataUrl ? opts.visionModel : opts.model;
      const userContent: unknown[] = [{ type: "text", text: foodParseUserText(text, locale) }];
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
      return { result: parseFoodJson(msg?.content, aiBadResponse), usage: usageOf(model, c) };
    },

    async assessBody(input) {
      const model = opts.visionModel;
      const c = await request<ChatCompletion>("/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          messages: [
            { role: "system", content: BODY_ASSESS_SYSTEM_PROMPT },
            {
              role: "user",
              content: [
                { type: "text", text: bodyAssessUserText(input) },
                { type: "image_url", image_url: { url: input.imageDataUrl, detail: "auto" } },
              ],
            },
          ],
          response_format: { type: "json_schema", json_schema: { name: "body_assessment", strict: true, schema: BODY_ASSESS_JSON_SCHEMA } },
        }),
      });
      const msg = c.choices?.[0]?.message;
      if (msg?.refusal) throw new AppError(422, "ai_rejected", "ИИ отказался обрабатывать это фото.");
      return { result: parseBodyJson(msg?.content, aiBadResponse), usage: usageOf(model, c) };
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

    transcribe: whisper.transcribe,
  };
}
