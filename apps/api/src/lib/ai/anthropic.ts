import Anthropic, {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  AuthenticationError,
  BadRequestError,
  NotFoundError,
  PaymentRequiredError,
  PermissionDeniedError,
  RateLimitError,
} from "@anthropic-ai/sdk";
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
  withoutNullableTypes,
  type AiProvider,
  type AiUsageInfo,
} from "./provider.js";

/**
 * Anthropic Claude (платный API). Фото, текст и чат; расшифровки голоса у Claude нет —
 * голос подключается отдельным поставщиком (Groq или OpenAI).
 */
export interface AnthropicOptions {
  apiKey: string;
  model: string;
  timeoutMs: number;
  /** Повторы при временных ошибках (по умолчанию 1). */
  maxRetries?: number;
  /** Для тестов: подмена fetch. */
  fetchImpl?: typeof fetch;
}

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
type ImageType = (typeof IMAGE_TYPES)[number];

function mapError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  const detail = e instanceof APIError ? `anthropic HTTP ${e.status ?? "-"} ${e.message}` : `anthropic ${String(e)}`;
  if (e instanceof APIConnectionTimeoutError || e instanceof APIConnectionError) return aiTimeoutError().withInternalDetail(detail);
  if (e instanceof RateLimitError) return new AppError(503, "ai_busy", "ИИ сейчас перегружен или исчерпан лимит поставщика. Попробуйте позже.").withInternalDetail(detail);
  if (e instanceof AuthenticationError || e instanceof PermissionDeniedError || e instanceof PaymentRequiredError || e instanceof NotFoundError) {
    return new AppError(503, "ai_not_configured", "ИИ настроен неверно. Обратитесь к администратору.").withInternalDetail(detail);
  }
  if (e instanceof BadRequestError) return new AppError(422, "ai_rejected", "ИИ не смог обработать запрос. Попробуйте другое фото или описание.").withInternalDetail(detail);
  return new AppError(502, "ai_error", "ИИ временно недоступен. Попробуйте позже.").withInternalDetail(detail);
}

function imageBlock(dataUrl: string): Anthropic.ImageBlockParam {
  const m = /^data:([^;,]+);base64,(.*)$/s.exec(dataUrl);
  if (!m || !(IMAGE_TYPES as readonly string[]).includes(m[1]!)) throw new AppError(400, "bad_image", "Некорректное изображение");
  return { type: "image", source: { type: "base64", media_type: m[1] as ImageType, data: m[2]! } };
}

export function createAnthropicProvider(opts: AnthropicOptions): AiProvider {
  const client = new Anthropic({
    apiKey: opts.apiKey,
    timeout: opts.timeoutMs,
    maxRetries: opts.maxRetries ?? 1,
    ...(opts.fetchImpl ? { fetch: opts.fetchImpl } : {}),
  });

  const usageOf = (m: Anthropic.Message): AiUsageInfo => ({ model: m.model, inputTokens: m.usage.input_tokens, outputTokens: m.usage.output_tokens });

  function textOf(m: Anthropic.Message): string {
    if (m.stop_reason === "refusal") throw new AppError(422, "ai_rejected", "ИИ отказался обрабатывать этот запрос.");
    return m.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("")
      .trim();
  }

  async function call(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message> {
    try {
      return await client.messages.create(params);
    } catch (e) {
      throw mapError(e);
    }
  }

  return {
    name: "anthropic",

    async parseFood({ text, imageDataUrl, locale }) {
      const content: Anthropic.ContentBlockParam[] = [];
      if (imageDataUrl) content.push(imageBlock(imageDataUrl));
      content.push({ type: "text", text: foodParseUserText(text, locale) });
      const msg = await call({
        model: opts.model,
        max_tokens: 16000,
        system: FOOD_PARSE_SYSTEM_PROMPT,
        messages: [{ role: "user", content }],
        output_config: {
          effort: "low",
          format: { type: "json_schema", schema: withoutNullableTypes(FOOD_PARSE_JSON_SCHEMA) as Record<string, unknown> },
        },
      });
      if (msg.stop_reason === "max_tokens") throw aiBadResponse().withInternalDetail("anthropic: max_tokens");
      return { result: parseFoodJson(textOf(msg), aiBadResponse), usage: usageOf(msg) };
    },

    async assessBody(input) {
      const msg = await call({
        model: opts.model,
        max_tokens: 16000,
        system: BODY_ASSESS_SYSTEM_PROMPT,
        messages: [{ role: "user", content: [imageBlock(input.imageDataUrl), { type: "text", text: bodyAssessUserText(input) }] }],
        output_config: {
          effort: "low",
          format: { type: "json_schema", schema: withoutNullableTypes(BODY_ASSESS_JSON_SCHEMA) as Record<string, unknown> },
        },
      });
      if (msg.stop_reason === "max_tokens") throw aiBadResponse().withInternalDetail("anthropic: max_tokens");
      return { result: parseBodyJson(textOf(msg), aiBadResponse), usage: usageOf(msg) };
    },

    async chat({ system, messages }) {
      const msg = await call({
        model: opts.model,
        max_tokens: 16000,
        system,
        messages: messages.map((m) => ({ role: m.role, content: m.content })),
        output_config: { effort: "low" },
      });
      const text = textOf(msg);
      if (!text) throw new AppError(502, "ai_bad_response", "ИИ вернул пустой ответ. Попробуйте ещё раз.");
      return { text, usage: usageOf(msg) };
    },
  };
}
