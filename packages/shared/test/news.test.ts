import { describe, expect, it } from "vitest";
import { classifyNewsTopic, cleanNewsText, isBodyScienceText, isLowValueNews, newsQuerySchema, safeHttpsUrl, youtubeVideoId } from "../src/news.js";

describe("новости: тема по тексту", () => {
  it.each([
    ["«Зенит» обыграл «Спартак» в матче РПЛ", "football"],
    ["Овечкин забросил 900-ю шайбу в НХЛ", "hockey"],
    ["Медведев вышел в полуфинал турнира ATP в Дубае", "tennis"],
    ["Усик защитил титулы чемпиона мира по боксу", "combat"],
    ["Норвежцы выиграли эстафету на этапе Кубка мира по биатлону", "winter"],
    ["Московский марафон соберёт 30 тысяч бегунов", "running"],
    ["Силовые тренировки дважды в неделю снижают риск диабета", "fitness"],
    ["Учёные выяснили, как недосып влияет на метаболизм", "science"],
    ["New study links sleep and muscle recovery", "science"],
    ["Biathlon World Cup: Norway wins relay", "winter"],
  ])("%s → %s", (text, topic) => {
    expect(classifyNewsTopic(text)).toBe(topic);
  });

  it("не путает похожие слова", () => {
    expect(classifyNewsTopic("Реальный рост цен на бензин")).toBeNull();
    expect(classifyNewsTopic("Совет директоров одобрил сделку")).toBeNull();
    expect(classifyNewsTopic("Новый бегемот в зоопарке")).toBeNull();
    expect(isBodyScienceText("Астрономы нашли новую экзопланету")).toBe(false);
    expect(isBodyScienceText("Белок в рационе пожилых людей замедляет потерю мышц")).toBe(true);
    expect(isBodyScienceText("Не сжигать, а перерабатывать: учёные из России разработали технологию переработки шин")).toBe(false);
    expect(isBodyScienceText("Турбулентность вместо диффузии: учёные проследили динамику аэрозольного облака")).toBe(false);
  });

  it("трансляции и ставки отсеиваются", () => {
    expect(isLowValueNews("Оттава – Баффало: смотреть онлайн прямую трансляцию матча")).toBe(true);
    expect(isLowValueNews("Прогноз и ставки на матч «Зенит» — «Спартак»")).toBe(true);
    expect(isLowValueNews("«Зенит» обыграл «Спартак»")).toBe(false);
  });
});

describe("новости: очистка данных из чужих лент", () => {
  it("HTML → короткий текст", () => {
    const html = '<![CDATA[<p>Первый&nbsp;абзац &laquo;новости&raquo;</p><script>alert(1)</script><img src="x.jpg"/>Второй &amp; третий]]>';
    expect(cleanNewsText(html)).toBe("Первый абзац «новости» Второй & третий");
    expect(cleanNewsText("&lt;b&gt;жирный&lt;/b&gt; текст")).toBe("жирный текст");
    const long = "слово ".repeat(100);
    const cut = cleanNewsText(long, 50);
    expect(cut.length).toBeLessThanOrEqual(50);
    expect(cut.endsWith("слово…")).toBe(true);
  });

  it("только безопасные https-ссылки", () => {
    expect(safeHttpsUrl("https://img.example.com/a.jpg?w=1&amp;h=2")).toBe("https://img.example.com/a.jpg?w=1&h=2");
    expect(safeHttpsUrl("http://img.example.com/a.jpg")).toBeNull();
    expect(safeHttpsUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpsUrl("https://user:pass@example.com/")).toBeNull();
    expect(safeHttpsUrl("не ссылка")).toBeNull();
  });

  it("ID ролика YouTube", () => {
    expect(youtubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(youtubeVideoId("https://youtu.be/dQw4w9WgXcQ?t=5")).toBe("dQw4w9WgXcQ");
    expect(youtubeVideoId("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(youtubeVideoId("https://example.com/watch?v=dQw4w9WgXcQ")).toBeNull();
  });

  it("параметры запроса ленты", () => {
    expect(newsQuerySchema.parse({})).toMatchObject({ topic: "all", limit: 15, ownLanguage: false });
    expect(newsQuerySchema.parse({ topic: "hockey", limit: "5", ownLanguage: "true" })).toMatchObject({ topic: "hockey", limit: 5, ownLanguage: true });
    expect(newsQuerySchema.safeParse({ topic: "chess" }).success).toBe(false);
  });
});
