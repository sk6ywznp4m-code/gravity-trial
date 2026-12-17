import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { createAnthropicProvider } from "../src/lib/ai/anthropic.js";
import { devParseText } from "../src/lib/ai/dev.js";
import { GEMINI_FOOD_SCHEMA, createGeminiProvider } from "../src/lib/ai/gemini.js";
import { createAiService } from "../src/lib/ai/index.js";
import { createOpenAiProvider, createWhisperTranscriber } from "../src/lib/ai/openai.js";

const BASE = {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db_test",
  JWT_SECRET: "test-secret-test-secret-test-secret-1234",
  TELEGRAM_BOT_TOKEN: "123456:TEST_TOKEN_for_unit_tests_only",
};

type Call = { url: string; init: RequestInit };

function fakeFetch(status: number, body: unknown, calls: Call[] = []): typeof fetch {
  return seqFetch([[status, body]], calls);
}

/** Отвечает по очереди заданными ответами (последний повторяется). */
function seqFetch(responses: [number, unknown][], calls: Call[] = []): typeof fetch {
  return (async (url: string | URL | Request, init: RequestInit) => {
    calls.push({ url: String(url), init });
    const [status, body] = responses[Math.min(calls.length - 1, responses.length - 1)]!;
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
}

const FOOD_JSON = JSON.stringify({
  items: [{ name: "гречка", nameEn: "buckwheat", grams: 180, gramsExplicit: false, weightState: "cooked", confidence: 0.8 }],
});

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

const PROD = { ...BASE, NODE_ENV: "production", INTERNAL_API_TOKEN: "x".repeat(32) };

describe("выбор поставщика ИИ", () => {
  it("ключ → openai; без ключа вне production → dev; production без ключа → выключен", () => {
    expect(loadConfig({ ...BASE, NODE_ENV: "test", OPENAI_API_KEY: "sk-x" }).aiProvider).toBe("openai");
    expect(loadConfig({ ...BASE, NODE_ENV: "development" }).aiProvider).toBe("dev");
    const off = loadConfig(PROD);
    expect([off.aiProvider, off.aiTranscriber]).toEqual([null, null]);
  });

  it("тестовый ИИ в production запрещён", () => {
    expect(() => loadConfig({ ...PROD, AI_PROVIDER: "dev" })).toThrow();
  });

  it("авто: Gemini → Anthropic → OpenAI; голос — тем же поставщиком", () => {
    const g = loadConfig({ ...PROD, GEMINI_API_KEY: "g", ANTHROPIC_API_KEY: "a", OPENAI_API_KEY: "o" });
    expect([g.aiProvider, g.aiTranscriber]).toEqual(["gemini", "gemini"]);
    const a = loadConfig({ ...PROD, ANTHROPIC_API_KEY: "a", OPENAI_API_KEY: "o" });
    expect([a.aiProvider, a.aiTranscriber]).toEqual(["anthropic", "openai"]);
  });

  it("Claude без расшифровки голоса: Groq, если есть ключ; иначе голос выключен", () => {
    expect(loadConfig({ ...PROD, ANTHROPIC_API_KEY: "a", GROQ_API_KEY: "q", OPENAI_API_KEY: "o" }).aiTranscriber).toBe("groq");
    const a = loadConfig({ ...PROD, ANTHROPIC_API_KEY: "a" });
    expect([a.aiProvider, a.aiTranscriber]).toEqual(["anthropic", null]);
  });

  it("явный выбор без ключа — ошибка запуска с понятным текстом", () => {
    expect(() => loadConfig({ ...PROD, AI_PROVIDER: "anthropic" })).toThrow(/ANTHROPIC_API_KEY/);
    expect(() => loadConfig({ ...PROD, GEMINI_API_KEY: "g", AI_TRANSCRIBE_PROVIDER: "groq" })).toThrow(/GROQ_API_KEY/);
    expect(loadConfig({ ...PROD, GEMINI_API_KEY: "g", AI_TRANSCRIBE_PROVIDER: "none" }).aiTranscriber).toBeNull();
    expect(loadConfig({ ...PROD, GEMINI_API_KEY: "g", OPENAI_API_KEY: "o", AI_PROVIDER: "openai" }).aiProvider).toBe("openai");
  });
});

describe("сведения для согласия", () => {
  it("бесплатный Gemini: отдельная версия согласия и предупреждение об использовании данных", () => {
    const ai = createAiService(loadConfig({ ...PROD, GEMINI_API_KEY: "g" }))!;
    expect(ai).toMatchObject({ name: "gemini", consentVersion: "gemini-free", dataUsedForTraining: true, processors: ["Google Gemini"] });
    expect(ai.transcriber?.name).toBe("gemini");
    const paid = createAiService(loadConfig({ ...PROD, GEMINI_API_KEY: "g", GEMINI_PAID_TIER: "true" }))!;
    expect(paid).toMatchObject({ consentVersion: "gemini", dataUsedForTraining: false });
  });

  it("Claude + Groq: оба получателя названы, версия согласия ≤ 20 символов", () => {
    const ai = createAiService(loadConfig({ ...PROD, ANTHROPIC_API_KEY: "a", GROQ_API_KEY: "q" }))!;
    expect(ai).toMatchObject({ name: "anthropic", consentVersion: "claude+groq", processors: ["Anthropic Claude", "Groq"] });
    expect(ai.transcriber?.name).toBe("groq");
    const longest = createAiService(loadConfig({ ...PROD, ANTHROPIC_API_KEY: "a", GEMINI_API_KEY: "g", AI_PROVIDER: "anthropic", AI_TRANSCRIBE_PROVIDER: "gemini" }))!;
    expect(longest.consentVersion).toBe("claude+gemini-free");
    expect(longest.consentVersion.length).toBeLessThanOrEqual(20);
    expect(longest.dataUsedForTraining).toBe(true);
  });

  it("ИИ выключен — сервиса нет", () => {
    expect(createAiService(loadConfig(PROD))).toBeNull();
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
    const r = await ai.transcribe!({ audio: Buffer.alloc(500), mimeType: "audio/ogg", locale: "ru" });
    expect(r.text).toBe("двести грамм риса");
    expect(r.usage.audioSeconds).toBe(4);
    const form = calls[0]!.init.body as FormData;
    expect((form.get("file") as File).name).toBe("voice.ogg");
    expect(form.get("model")).toBe("m-audio");
  });
});

describe("расшифровка через Groq", () => {
  it("OpenAI-совместимый запрос на адрес Groq со своим ключом и моделью", async () => {
    const calls: Call[] = [];
    const t = createWhisperTranscriber({
      name: "groq",
      apiKey: "gsk-test",
      baseUrl: "https://api.groq.test/openai/v1",
      model: "whisper-x",
      timeoutMs: 1000,
      fetchImpl: fakeFetch(200, { text: "яблоко" }, calls),
    });
    const r = await t.transcribe({ audio: Buffer.alloc(500), mimeType: "audio/webm;codecs=opus", locale: "ru" });
    expect(r).toMatchObject({ text: "яблоко", usage: { model: "whisper-x" } });
    expect(calls[0]!.url).toBe("https://api.groq.test/openai/v1/audio/transcriptions");
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe("Bearer gsk-test");
  });
});

const gemini = (f: typeof fetch) =>
  createGeminiProvider({ apiKey: "g-key", baseUrl: "https://gemini.example.test/v1beta/", model: "g-model", transcribeModel: "g-audio", timeoutMs: 1000, fetchImpl: f });

const geminiOk = (text: string, extra: Record<string, unknown> = {}) => ({
  candidates: [{ content: { role: "model", parts: [{ text: "размышления", thought: true }, { text }] }, finishReason: "STOP" }],
  usageMetadata: { promptTokenCount: 700, candidatesTokenCount: 40, thoughtsTokenCount: 10 },
  ...extra,
});

/** Есть ли в JSON-схеме типы-массивы вида ["string","null"]. */
const hasTypeArrays = (v: unknown): boolean =>
  Array.isArray(v) ? v.some(hasTypeArrays) : v && typeof v === "object" ? Object.entries(v).some(([k, x]) => (k === "type" && Array.isArray(x)) || hasTypeArrays(x)) : false;

describe("адаптер Gemini", () => {
  it("схема ответа без nullable-типов; необязательные поля убраны из required", () => {
    expect(hasTypeArrays(GEMINI_FOOD_SCHEMA)).toBe(false);
    const s = GEMINI_FOOD_SCHEMA as { required: string[]; properties: { items: { items: { required: string[] } } } };
    expect(s.required).toEqual(["items"]);
    expect(s.properties.items.items.required).not.toContain("per100g");
    expect(s.properties.items.items.required).toContain("grams");
  });

  it("разбор фото: адрес модели, ключ в заголовке, картинка inlineData, «размышления» пропускаются", async () => {
    const calls: Call[] = [];
    const r = await gemini(fakeFetch(200, geminiOk(FOOD_JSON), calls)).parseFood({ imageDataUrl: "data:image/jpeg;base64,AAAA", locale: "ru" });
    expect(r.result.items[0]).toMatchObject({ name: "гречка", grams: 180 });
    expect(r.usage).toEqual({ model: "g-model", inputTokens: 700, outputTokens: 50 });
    expect(calls[0]!.url).toBe("https://gemini.example.test/v1beta/models/g-model:generateContent");
    expect((calls[0]!.init.headers as Record<string, string>)["x-goog-api-key"]).toBe("g-key");
    const body = JSON.parse(calls[0]!.init.body as string);
    expect(body.contents[0].parts[1]).toEqual({ inlineData: { mimeType: "image/jpeg", data: "AAAA" } });
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.generationConfig.responseJsonSchema).toBeDefined();
    expect(body.systemInstruction.parts[0].text).toContain("распознавания еды");
  });

  it("если модель не принимает расширенные настройки (400) — один повтор с базовыми", async () => {
    const calls: Call[] = [];
    const f = seqFetch([[400, { error: { code: 400, status: "INVALID_ARGUMENT", message: "Unknown field" } }], [200, geminiOk(FOOD_JSON)]], calls);
    const r = await gemini(f).parseFood({ text: "гречка", locale: "ru" });
    expect(r.result.items).toHaveLength(1);
    expect(calls).toHaveLength(2);
    const second = JSON.parse(calls[1]!.init.body as string);
    expect(second.generationConfig.responseJsonSchema).toBeUndefined();
    expect(second.generationConfig.thinkingConfig).toBeUndefined();
  });

  it("ошибки: неверный ключ (400 API_KEY_INVALID) без повтора, лимит 429, блокировка контента", async () => {
    const calls: Call[] = [];
    const badKey = { error: { code: 400, status: "INVALID_ARGUMENT", message: "API key not valid", details: [{ reason: "API_KEY_INVALID" }] } };
    await expect(gemini(fakeFetch(400, badKey, calls)).chat({ system: "s", messages: [] })).rejects.toMatchObject({ statusCode: 503, code: "ai_not_configured" });
    expect(calls).toHaveLength(1);
    await expect(gemini(fakeFetch(429, { error: { status: "RESOURCE_EXHAUSTED" } })).chat({ system: "s", messages: [] })).rejects.toMatchObject({ code: "ai_busy" });
    await expect(gemini(fakeFetch(200, { promptFeedback: { blockReason: "SAFETY" } })).chat({ system: "s", messages: [] })).rejects.toMatchObject({ code: "ai_rejected" });
    const blocked = { candidates: [{ content: { parts: [] }, finishReason: "SAFETY" }] };
    await expect(gemini(fakeFetch(200, blocked)).parseFood({ text: "x", locale: "ru" })).rejects.toMatchObject({ code: "ai_rejected" });
    await expect(gemini(fakeFetch(200, geminiOk("не json"))).parseFood({ text: "x", locale: "ru" })).rejects.toMatchObject({ code: "ai_bad_response" });
    // Причина — в журнале (поля, без текста пользователя)
    await expect(gemini(fakeFetch(200, geminiOk('{"items":[{"food":"стейк"}]}'))).parseFood({ text: "x", locale: "ru" })).rejects.toMatchObject({
      code: "ai_bad_response",
      internalDetail: expect.stringContaining("keys: food"),
    });
  });

  it("ответ с мелкими отступлениями от формата принимается", async () => {
    const json = JSON.stringify({
      items: [
        { name: "стейк говяжий", grams: "250 г", weightState: "cooked", confidence: 90, components: [] },
        { name: "картофель", grams: 150, per100g: { kcal: "93", proteinG: 2.5, fatG: 0.1, carbsG: 21 }, components: [{ name: "масло", grams: 0 }] },
      ],
    });
    const r = await gemini(fakeFetch(200, geminiOk("```json\n" + json + "\n```"))).parseFood({ text: "стейк, картошка", locale: "ru" });
    expect(r.result.items.map((i) => [i.name, i.grams, i.components])).toEqual([
      ["стейк говяжий", 250, null],
      ["картофель", 150, null],
    ]);
    expect(r.result.items[0]!.confidence).toBe(0.9);
    expect(r.result.items[1]!.per100g).toEqual({ kcal: 93, proteinG: 2.5, fatG: 0.1, carbsG: 21 });
  });

  it("чат: роли user/model и системная инструкция", async () => {
    const calls: Call[] = [];
    const r = await gemini(fakeFetch(200, geminiOk("Отличный вопрос!"), calls)).chat({
      system: "правила",
      messages: [
        { role: "user", content: "привет" },
        { role: "assistant", content: "здравствуйте" },
        { role: "user", content: "что съесть?" },
      ],
    });
    expect(r.text).toBe("Отличный вопрос!");
    const body = JSON.parse(calls[0]!.init.body as string);
    expect(body.contents.map((c: { role: string }) => c.role)).toEqual(["user", "model", "user"]);
    expect(body.systemInstruction.parts[0].text).toBe("правила");
  });

  it("расшифровка голоса: аудио inlineData без параметров кодека, отдельная модель", async () => {
    const calls: Call[] = [];
    const ai = gemini(fakeFetch(200, geminiOk("«двести грамм риса»"), calls));
    const r = await ai.transcribe!({ audio: Buffer.from("abc"), mimeType: "audio/webm;codecs=opus", locale: "ru" });
    expect(r.text).toBe("двести грамм риса");
    expect(calls[0]!.url).toContain("/models/g-audio:generateContent");
    const body = JSON.parse(calls[0]!.init.body as string);
    expect(body.contents[0].parts[1].inlineData).toEqual({ mimeType: "audio/webm", data: Buffer.from("abc").toString("base64") });
  });
});

const claude = (f: typeof fetch) => createAnthropicProvider({ apiKey: "sk-ant-test", model: "c-model", timeoutMs: 5000, maxRetries: 0, fetchImpl: f });

const claudeOk = (text: string, stop = "end_turn") => ({
  id: "msg_1",
  type: "message",
  role: "assistant",
  model: "c-model",
  content: [{ type: "text", text }],
  stop_reason: stop,
  stop_sequence: null,
  usage: { input_tokens: 800, output_tokens: 50 },
});

describe("адаптер Claude (Anthropic)", () => {
  it("разбор фото: картинка base64, структурированный ответ по схеме, учёт токенов", async () => {
    const calls: Call[] = [];
    const r = await claude(fakeFetch(200, claudeOk(FOOD_JSON), calls)).parseFood({ imageDataUrl: "data:image/png;base64,AAAA", locale: "ru" });
    expect(r.result.items[0]).toMatchObject({ name: "гречка" });
    expect(r.usage).toEqual({ model: "c-model", inputTokens: 800, outputTokens: 50 });
    expect(calls[0]!.url).toMatch(/\/v1\/messages$/);
    const body = JSON.parse(calls[0]!.init.body as string);
    expect(body.model).toBe("c-model");
    expect(body.messages[0].content[0]).toEqual({ type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } });
    expect(body.output_config.format.type).toBe("json_schema");
    expect(hasTypeArrays(body.output_config.format.schema)).toBe(false);
    expect(body.temperature).toBeUndefined();
  });

  it("отказ модели и ошибки API переводятся в понятные коды", async () => {
    await expect(claude(fakeFetch(200, claudeOk("", "refusal"))).chat({ system: "s", messages: [{ role: "user", content: "x" }] })).rejects.toMatchObject({ code: "ai_rejected" });
    const err = (type: string) => ({ type: "error", error: { type, message: "m" } });
    await expect(claude(fakeFetch(401, err("authentication_error"))).chat({ system: "s", messages: [] })).rejects.toMatchObject({ code: "ai_not_configured" });
    await expect(claude(fakeFetch(429, err("rate_limit_error"))).chat({ system: "s", messages: [] })).rejects.toMatchObject({ code: "ai_busy" });
    await expect(claude(fakeFetch(400, err("invalid_request_error"))).chat({ system: "s", messages: [] })).rejects.toMatchObject({ code: "ai_rejected" });
    await expect(claude(fakeFetch(500, err("api_error"))).chat({ system: "s", messages: [] })).rejects.toMatchObject({ code: "ai_error" });
  });

  it("у Claude нет расшифровки голоса", () => {
    expect(claude(fakeFetch(200, {})).transcribe).toBeUndefined();
  });
});

describe("Gemini: запасные модели", () => {
  /** Ответ зависит от модели в адресе; "hang" — модель не отвечает (таймаут). */
  function byModel(map: Record<string, [number, unknown] | "hang">, calls: Call[] = []): typeof fetch {
    return (async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), init });
      const model = /models\/([^:]+):/.exec(String(url))![1]!;
      const r = map[model];
      if (!r || r === "hang") throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
      return new Response(JSON.stringify(r[1]), { status: r[0], headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;
  }
  const chain = (f: typeof fetch) =>
    createGeminiProvider({ apiKey: "k", baseUrl: "https://g.test/v1beta", model: "main", fallbackModels: ["gemini-2.5-flash", "spare"], transcribeModel: "main", timeoutMs: 45_000, fetchImpl: f });

  it("основная модель не отвечает → ответ запасной; её модель записывается в учёт", async () => {
    const calls: Call[] = [];
    const ai = chain(byModel({ main: "hang", "gemini-2.5-flash": [200, geminiOk(FOOD_JSON)] }, calls));
    const r = await ai.parseFood({ text: "гречка", locale: "ru" });
    expect(r.result.items).toHaveLength(1);
    expect(r.usage.model).toBe("gemini-2.5-flash");
    expect(calls.map((c) => /models\/([^:]+):/.exec(c.url)![1])).toEqual(["main", "gemini-2.5-flash"]);
    // у моделей 2.x «размышления» выключаются бюджетом 0, а не уровнем
    expect(JSON.parse(calls[1]!.init.body as string).generationConfig.thinkingConfig).toEqual({ thinkingBudget: 0 });
    // следующая попытка сразу идёт в сработавшую модель
    await ai.parseFood({ text: "гречка", locale: "ru" });
    expect(/models\/([^:]+):/.exec(calls[2]!.url)![1]).toBe("gemini-2.5-flash");
  });

  it("исчерпан лимит основной модели (429) → следующая", async () => {
    const ai = chain(byModel({ main: [429, { error: { status: "RESOURCE_EXHAUSTED" } }], "gemini-2.5-flash": [500, {}], spare: [200, geminiOk("привет")] }));
    const r = await ai.chat({ system: "s", messages: [{ role: "user", content: "x" }] });
    expect(r).toMatchObject({ text: "привет", usage: { model: "spare" } });
  });

  it("все модели недоступны — понятная ошибка с подробностями для журнала; отказ по содержимому не перебирает модели", async () => {
    const err = await chain(byModel({})).chat({ system: "s", messages: [] }).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "ai_timeout" });
    expect((err as { internalDetail: string }).internalDetail).toContain("main");
    const calls: Call[] = [];
    await expect(chain(byModel({ main: [200, { promptFeedback: { blockReason: "SAFETY" } }] }, calls)).chat({ system: "s", messages: [] })).rejects.toMatchObject({ code: "ai_rejected" });
    expect(calls).toHaveLength(1);
  });
});

describe("оценка телосложения по фото — поставщики", () => {
  const BODY_JSON = JSON.stringify({
    isBodyVisible: true,
    bodyFatLow: 16,
    bodyFatHigh: 20,
    confidence: 0.7,
    observations: ["Плечи развиты хорошо"],
    focusAreas: ["legs", "core"],
    note: null,
  });
  const input = {
    imageDataUrl: "data:image/jpeg;base64,AAAA",
    view: "side",
    context: { sex: "male", age: 34, heightCm: 180, weightKg: 82 },
    locale: "ru" as const,
  };

  it("OpenAI: строгая схема, модель для изображений, данные анкеты в тексте", async () => {
    const calls: Call[] = [];
    const r = await provider(fakeFetch(200, { choices: [{ message: { content: BODY_JSON } }], usage: { prompt_tokens: 1000, completion_tokens: 80 } }, calls)).assessBody(input);
    expect(r.result).toMatchObject({ bodyFatLow: 16, bodyFatHigh: 20, focusAreas: ["legs", "core"] });
    const body = JSON.parse(calls[0]!.init.body as string);
    expect(body.model).toBe("m-vision");
    expect(body.response_format.json_schema.name).toBe("body_assessment");
    expect(body.response_format.json_schema.strict).toBe(true);
    expect(body.messages[0].content).toContain("без диагнозов");
    expect(body.messages[1].content[0].text).toContain("Рост: 180 см");
    expect(body.messages[1].content[0].text).toContain("сбоку");
  });

  it("Gemini: схема без nullable-типов, фото inlineData", async () => {
    const calls: Call[] = [];
    const r = await gemini(fakeFetch(200, geminiOk(BODY_JSON), calls)).assessBody(input);
    expect(r.result.bodyFatHigh).toBe(20);
    const body = JSON.parse(calls[0]!.init.body as string);
    expect(hasTypeArrays(body.generationConfig.responseJsonSchema)).toBe(false);
    expect(body.contents[0].parts[1]).toEqual({ inlineData: { mimeType: "image/jpeg", data: "AAAA" } });
    expect(body.systemInstruction.parts[0].text).toContain("телосложения");
  });

  it("некорректный ответ модели → ai_bad_response", async () => {
    await expect(provider(fakeFetch(200, { choices: [{ message: { content: "{}" } }] })).assessBody(input)).rejects.toMatchObject({ code: "ai_bad_response" });
  });

  it("Claude: изображение отдельным блоком и схема ответа", async () => {
    const calls: Call[] = [];
    const f = (async (url: string | URL | Request, init: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(
        JSON.stringify({ id: "m", type: "message", role: "assistant", model: "c-model", content: [{ type: "text", text: BODY_JSON }], stop_reason: "end_turn", usage: { input_tokens: 900, output_tokens: 70 } }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;
    const r = await createAnthropicProvider({ apiKey: "a-key", model: "c-model", timeoutMs: 1000, maxRetries: 0, fetchImpl: f }).assessBody(input);
    expect(r.result.focusAreas).toEqual(["legs", "core"]);
    expect(r.usage).toEqual({ model: "c-model", inputTokens: 900, outputTokens: 70 });
    const body = JSON.parse(calls[0]!.init.body as string);
    expect(body.messages[0].content[0]).toMatchObject({ type: "image", source: { type: "base64", media_type: "image/jpeg" } });
    expect(body.output_config.format.type).toBe("json_schema");
  });
});
