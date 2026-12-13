import type { AppConfig } from "../../config.js";
import { devProvider } from "./dev.js";
import { createOpenAiProvider } from "./openai.js";
import type { AiProvider } from "./provider.js";

export type { AiProvider } from "./provider.js";

/** Создаёт поставщика ИИ по конфигурации; null — ИИ выключен. */
export function createAiProvider(config: AppConfig): AiProvider | null {
  if (config.aiProvider === "openai") {
    return createOpenAiProvider({
      apiKey: config.OPENAI_API_KEY,
      baseUrl: config.OPENAI_BASE_URL,
      model: config.OPENAI_MODEL,
      visionModel: config.OPENAI_VISION_MODEL,
      transcribeModel: config.OPENAI_TRANSCRIBE_MODEL,
      timeoutMs: config.AI_TIMEOUT_MS,
    });
  }
  if (config.aiProvider === "dev") return devProvider;
  return null;
}
