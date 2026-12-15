import type { AiFoodItem } from "@form/shared";
import type { AiProvider } from "./provider.js";

/**
 * Тестовый ИИ для разработки и автотестов: без сети и без затрат.
 * Ответы детерминированные и помечены как DEV — это НЕ настоящее распознавание.
 * В production не используется (см. resolveAiProvider).
 */
const usage = { model: "dev-stub", inputTokens: 0, outputTokens: 0 };

const GRAMS_RE = /(\d+(?:[.,]\d+)?)\s*(?:граммов|грамма|грамм|гр|г|мл|ml|g)(?![a-zа-яё])\.?/i;

function nameAndGrams(part: string): { name: string; grams: number; explicit: boolean } {
  const m = part.match(GRAMS_RE);
  const grams = m ? Number(m[1]!.replace(",", ".")) : 150;
  const name = (m ? part.replace(m[0], "") : part).replace(/\s+/g, " ").trim().toLowerCase() || part.toLowerCase();
  return { name, grams: Math.min(Math.max(grams, 1), 3000), explicit: Boolean(m) };
}

/**
 * Разбор строки вида «200 г гречки, куриная грудка 150г и яблоко».
 * Состав блюда — в скобках через «+»: «паста 300 г (спагетти 200 г + бекон 30 г)».
 */
export function devParseText(text: string): AiFoodItem[] {
  return text
    .split(/,(?![^(]*\))|;|\n|\s+и\s+(?![^(]*\))|\s+плюс\s+|\s+and\s+/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 1)
    .slice(0, 15)
    .map((part) => {
      const inner = part.match(/\(([^)]*)\)/);
      const { name, grams, explicit } = nameAndGrams(inner ? part.replace(inner[0], " ") : part);
      const components = inner
        ? inner[1]!.split("+").map((c) => nameAndGrams(c)).map((c) => ({ name: c.name, nameEn: null, grams: c.grams, weightState: "cooked" as const }))
        : null;
      return { name, nameEn: null, grams, gramsExplicit: explicit, weightState: "as_sold" as const, confidence: 0.5, per100g: null, components };
    });
}

export const devProvider: AiProvider = {
  name: "dev",

  async parseFood({ text, imageDataUrl }) {
    if (imageDataUrl && !text) {
      return {
        result: {
          note: "DEV: тестовый ответ, фото не анализировалось",
          items: [
            { name: "гречка", nameEn: "buckwheat", grams: 180, gramsExplicit: false, weightState: "cooked", confidence: 0.6, per100g: { kcal: 110, proteinG: 4, fatG: 1, carbsG: 21 } },
            { name: "куриная грудка", nameEn: "chicken breast", grams: 120, gramsExplicit: false, weightState: "cooked", confidence: 0.6, per100g: { kcal: 165, proteinG: 31, fatG: 3.6, carbsG: 0 } },
          ],
        },
        usage,
      };
    }
    const items = devParseText(text ?? "");
    return { result: { items, note: items.length ? "DEV: тестовый разбор текста" : "DEV: еда не найдена" }, usage };
  },

  async chat({ messages }) {
    const last = [...messages].reverse().find((m) => m.role === "user")?.content ?? "";
    return {
      text: `[DEV] Тестовый ответ ИИ-тренера. Вы написали: «${last.slice(0, 200)}». Настоящий ИИ-тренер заработает после подключения ключа ИИ.`,
      usage,
    };
  },

  async assessBody({ context }) {
    // Детерминированный тестовый ответ: фото не анализируется.
    const female = context.sex === "female";
    return {
      result: {
        isBodyVisible: true,
        note: "DEV: тестовый ответ, фото не анализировалось",
        bodyFatLow: female ? 24 : 17,
        bodyFatHigh: female ? 28 : 21,
        confidence: 0.6,
        observations: ["DEV: тестовое наблюдение о плечах", "DEV: тестовое наблюдение о корпусе"],
        focusAreas: ["back", "core"],
      },
      usage,
    };
  },

  async transcribe() {
    return { text: "[DEV] 200 г гречки и куриная грудка 150 г", usage: { ...usage, audioSeconds: 3 } };
  },
};
