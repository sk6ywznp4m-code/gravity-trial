import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { devParseText } from "../src/lib/ai/dev.js";
import { createOpenAiProvider } from "../src/lib/ai/openai.js";

const BASE = {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db_test",
  JWT_SECRET: "test-secret-test-secret-test-secret-1234",
  TELEGRAM_BOT_TOKEN: "123456:TEST_TOKEN_for_unit_tests_only",
};

function fakeFetch(status: number, body: unknown, calls: { url: string; init: RequestInit }[] = []): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
}

const provider = (f: typeof fetch) =>
  createOpenAiProvider({
    apiKey: "sk-test",
    baseUrl: "https://api.example.test/v1/",
    model: "m-text",
    visionModel: "m-vision",
    transcribeModel: "m-audio",
    timeoutMs: 1000,
    fetchImpl: f,
  });

describe("выбор поставщика ИИ", () => {
  it("ключ → openai; без ключа вне production → dev; production без ключа → выключен", () => {
    expect(loadConfig({ ...BASE, NODE_ENV: "test", OPENAI_API_KEY: "sk-x" }).aiProvider).toBe("openai");
    expect(loadConfig({ ...BASE, NODE_ENV: "development" }).aiProvider).toBe("dev");
    expect(loadConfig({ ...BASE, NODE_ENV: "production", INTERNAL_API_TOKEN: "x".repeat(32) }).aiProvider).toBeNull();
  });

  it("тестовый ИИ в production запрещён", () => {
    expect(() => loadConfig({ ...BASE, NODE_ENV: "production", INTERNAL_API_TOKEN: "x".repeat(32), AI_PROVIDER: "dev" })).toThrow();
  });
});

describe("DEV-разбор текста", () => {
  it("делит на позиции и находит граммы", () => {
    const items = devParseText("200 г гречки, куриная грудка 150г и яблоко");
    expect(items.map((i) => [i.name, i.grams, i.gramsExplicit])).toEqual([
      ["гречки", 200, true],
      ["куриная грудка", 150, true],
      ["яблоко", 150, false],
    ]);
  });
});

describe("адаптер OpenAI", () => {
  it("разбор фото: строгая JSON-схема, модель для изображений, учёт токенов", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const content = JSON.stringify({
      note: null,
      items: [{ name: "гречка", nameEn: "buckwheat", grams: 180, gramsExplicit: false, weightState: "cooked", confidence: 0.8, per100g: null }],
    });
    const ai = provider(fakeFetch(200, { choices: [{ message: { content } }], usage: { prompt_tokens: 900, completion_tokens: 60 } }, calls));
    const r = await ai.parseFood({ imageDataUrl: "data:image/jpeg;base64,AAAA", locale: "ru" });
    expect(r.result.items[0]!.name).toBe("гречка");
    expect(r.usage).toEqual({ model: "m-vision", inputTokens: 900, outputTokens: 60 });
    expect(calls[0]!.url).toBe("https://api.example.test/v1/chat/completions");
    const body = JSON.parse(calls[0]!.init.body as string);
    expect(body.model).toBe("m-vision");
    expect(body.response_format.json_schema.strict).toBe(true);
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe("Bearer sk-test");
  });

  it("некорректный ответ модели → ai_bad_response", async () => {
    const ai = provider(fakeFetch(200, { choices: [{ message: { content: '{"items":[{"name":"x"}]}' } }] }));
    await expect(ai.parseFood({ text: "x", locale: "ru" })).rejects.toMatchObject({ code: "ai_bad_response" });
  });

  it("ошибки поставщика переводятся в понятные коды", async () => {
    await expect(provider(fakeFetch(429, {})).chat({ system: "s", messages: [] })).rejects.toMatchObject({ statusCode: 503, code: "ai_busy" });
    await expect(provider(fakeFetch(401, {})).chat({ system: "s", messages: [] })).rejects.toMatchObject({ code: "ai_not_configured" });
    await expect(provider(fakeFetch(500, {})).chat({ system: "s", messages: [] })).rejects.toMatchObject({ code: "ai_error" });
    const failing = (async () => {
      throw new Error("timeout");
    }) as unknown as typeof fetch;
    await expect(provider(failing).chat({ system: "s", messages: [] })).rejects.toMatchObject({ statusCode: 504, code: "ai_timeout" });
  });

  it("расшифровка голоса отправляет файл с расширением по формату", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const ai = provider(fakeFetch(200, { text: "  двести грамм риса ", duration: 4 }, calls));
    const r = await ai.transcribe({ audio: Buffer.alloc(500), mimeType: "audio/ogg", locale: "ru" });
    expect(r.text).toBe("двести грамм риса");
    expect(r.usage.audioSeconds).toBe(4);
    const form = calls[0]!.init.body as FormData;
    expect((form.get("file") as File).name).toBe("voice.ogg");
    expect(form.get("model")).toBe("m-audio");
  });
});
