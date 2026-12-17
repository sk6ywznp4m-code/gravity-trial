import type { AppConfig } from "../../config.js";
import { createAnthropicProvider } from "./anthropic.js";
import { devProvider } from "./dev.js";
import { createGeminiProvider } from "./gemini.js";
import { createOpenAiProvider, createWhisperTranscriber } from "./openai.js";
import type { AiProvider, AiProviderName, AiService, AiTranscriber, AiTranscriberName } from "./provider.js";

export type { AiProvider, AiService, AiTranscriber } from "./provider.js";

/** Названия получателей данных — показываются пользователю в согласии. */
const PROCESSOR_NAMES: Record<AiProviderName | AiTranscriberName, string | null> = {
  gemini: "Google Gemini",
  anthropic: "Anthropic Claude",
  openai: "OpenAI",
  groq: "Groq",
  dev: null, // тестовый адаптер: данные никуда не отправляются
};

const VERSION_CODES: Record<AiProviderName | AiTranscriberName, string> = {
  gemini: "gemini",
  anthropic: "claude",
  openai: "openai",
  groq: "groq",
  dev: "dev",
};

/**
 * Собирает ИИ приложения из основного поставщика и (необязательно) отдельной расшифровки голоса.
 * Версия согласия зависит от того, кому уходят данные: при смене поставщика согласие спрашивается заново.
 */
export function composeAiService(provider: AiProvider, transcriber: AiTranscriber | null, opts: { geminiPaidTier?: boolean } = {}): AiService {
  const names = [provider.name, ...(transcriber && transcriber.name !== provider.name ? [transcriber.name] : [])];
  const freeGemini = names.includes("gemini") && !opts.geminiPaidTier;
  const consentVersion = names.map((n) => (n === "gemini" && freeGemini ? "gemini-free" : VERSION_CODES[n])).join("+");
  return {
    name: provider.name,
    parseFood: (input) => provider.parseFood(input),
    chat: (input) => provider.chat(input),
    assessBody: (input) => provider.assessBody(input),
    transcriber,
    processors: names.map((n) => PROCESSOR_NAMES[n]).filter((n): n is string => n !== null),
    dataUsedForTraining: freeGemini,
    consentVersion,
  };
}

/** Поставщик как расшифровщик голоса (если умеет). */
export function asTranscriber(p: AiProvider): AiTranscriber | null {
  const transcribe = p.transcribe;
  if (!transcribe || p.name === "anthropic") return null;
  return { name: p.name, transcribe: (input) => transcribe(input) };
}

export function geminiFallbacks(config: AppConfig): string[] {
  return config.GEMINI_FALLBACK_MODELS.split(",")
    .map((m) => m.trim())
    .filter(Boolean);
}

function buildProvider(config: AppConfig, name: AiProviderName): AiProvider {
  switch (name) {
    case "gemini":
      return createGeminiProvider({
        apiKey: config.GEMINI_API_KEY,
        baseUrl: config.GEMINI_BASE_URL,
        model: config.GEMINI_MODEL,
        fallbackModels: geminiFallbacks(config),
        transcribeModel: config.GEMINI_TRANSCRIBE_MODEL || config.GEMINI_MODEL,
        timeoutMs: config.AI_TIMEOUT_MS,
      });
    case "anthropic":
      return createAnthropicProvider({ apiKey: config.ANTHROPIC_API_KEY, model: config.ANTHROPIC_MODEL, timeoutMs: config.AI_TIMEOUT_MS });
    case "openai":
      return createOpenAiProvider({
        apiKey: config.OPENAI_API_KEY,
        baseUrl: config.OPENAI_BASE_URL,
        model: config.OPENAI_MODEL,
        visionModel: config.OPENAI_VISION_MODEL,
        transcribeModel: config.OPENAI_TRANSCRIBE_MODEL,
        timeoutMs: config.AI_TIMEOUT_MS,
      });
    case "dev":
      return devProvider;
  }
}

function buildTranscriber(config: AppConfig, provider: AiProvider): AiTranscriber | null {
  const t = config.aiTranscriber;
  if (!t) return null;
  if (t === provider.name) return asTranscriber(provider);
  if (t === "groq") {
    return createWhisperTranscriber({
      name: "groq",
      apiKey: config.GROQ_API_KEY,
      baseUrl: config.GROQ_BASE_URL,
      model: config.GROQ_TRANSCRIBE_MODEL,
      timeoutMs: config.AI_TIMEOUT_MS,
    });
  }
  return asTranscriber(buildProvider(config, t));
}

/** Создаёт ИИ по конфигурации; null — ИИ выключен. */
export function createAiService(config: AppConfig): AiService | null {
  if (!config.aiProvider) return null;
  const provider = buildProvider(config, config.aiProvider);
  return composeAiService(provider, buildTranscriber(config, provider), { geminiPaidTier: config.GEMINI_PAID_TIER });
}
