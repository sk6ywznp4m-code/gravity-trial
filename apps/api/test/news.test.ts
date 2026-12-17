import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newsTopicFor, parseFeed, refreshNews } from "../src/services/news.js";
import { NEWS_SOURCES, type NewsSource } from "../src/services/news-sources.js";
import { auth, loginTelegram, setup, teardown, type TestCtx } from "./helpers.js";

const NOW = new Date("2026-12-14T12:00:00Z");
const ago = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toUTCString();

const rss = (items: string) => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel><title>Тест</title>${items}</channel></rss>`;

const RSS = rss(`
<item><title><![CDATA[«Зенит» обыграл «Спартак» &amp; вышел в лидеры]]></title><link>https://sport.example.com/news/1</link>
  <description><![CDATA[<p>Матч завершился со счётом 2:1.</p><img src="https://img.example.com/1.jpg">]]></description>
  <pubDate>${ago(1)}</pubDate></item>
<item><title>Овечкин забросил шайбу</title><link>https://sport.example.com/news/2</link>
  <enclosure url="https://img.example.com/2.jpg" type="image/jpeg" length="1"/><pubDate>${ago(2)}</pubDate></item>
<item><title>Без ссылки</title><pubDate>${ago(3)}</pubDate></item>
<item><title>Небезопасная ссылка</title><link>http://sport.example.com/news/3</link><pubDate>${ago(3)}</pubDate></item>
<item><title>Старая новость про теннис</title><link>https://sport.example.com/news/old</link><pubDate>${ago(24 * 30)}</pubDate></item>
<item><title>Оттава – Баффало: смотреть онлайн прямую трансляцию матча</title><link>https://sport.example.com/news/live</link><pubDate>${ago(1)}</pubDate></item>
<item><title>Курс валют вырос</title><link>https://sport.example.com/news/4</link><media:thumbnail url="http://img.example.com/insecure.jpg"/><pubDate>${ago(4)}</pubDate></item>
`);

const ATOM_YT = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
 <title>Channel</title>
 <entry><yt:videoId>dQw4w9WgXcQ</yt:videoId><title>How to squat properly</title>
  <link rel="alternate" href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"/><published>${new Date(NOW.getTime() - 3_600_000).toISOString()}</published>
  <media:group><media:title>How to squat</media:title><media:thumbnail url="https://i1.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg" width="480" height="360"/>
  <media:description>Science-based squat technique.</media:description></media:group></entry>
</feed>`;

const RDF = `<?xml version="1.0"?><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/">
<item><title>Учёные выяснили, как сон влияет на мышцы</title><link>https://science.example.com/a</link><description>Исследование на 500 добровольцах.</description><dc:date>${NOW.toISOString()}</dc:date></item>
<item><title>Астрономы нашли экзопланету</title><link>https://science.example.com/b</link><dc:date>${NOW.toISOString()}</dc:date></item>
</rdf:RDF>`;

const src = (over: Partial<NewsSource>): NewsSource => ({ id: "t", name: "Тест", url: "https://feeds.example.com/x", lang: "ru", kind: "article", topic: "other", ...over });

function fakeFetch(map: Record<string, { status?: number; body?: string; throws?: boolean }>): typeof fetch {
  return (async (input: string | URL | Request) => {
    const r = map[String(input)];
    if (!r || r.throws) throw new TypeError("fetch failed");
    return new Response(r.body ?? "", { status: r.status ?? 200 });
  }) as typeof fetch;
}

describe("разбор лент", () => {
  it("RSS 2.0: заголовок, анонс без HTML, картинка, только https", () => {
    const d = parseFeed(RSS);
    expect(d.map((x) => x.url)).toEqual([
      "https://sport.example.com/news/1",
      "https://sport.example.com/news/2",
      "https://sport.example.com/news/old",
      "https://sport.example.com/news/live",
      "https://sport.example.com/news/4",
    ]);
    expect(d[0]).toMatchObject({ title: "«Зенит» обыграл «Спартак» & вышел в лидеры", summary: "Матч завершился со счётом 2:1.", imageUrl: "https://img.example.com/1.jpg" });
    expect(d[1]!.imageUrl).toBe("https://img.example.com/2.jpg");
    expect(d[4]!.imageUrl).toBeNull(); // http-картинка отброшена
  });

  it("Atom YouTube: ролик, превью, описание", () => {
    const [v] = parseFeed(ATOM_YT);
    expect(v).toMatchObject({ videoId: "dQw4w9WgXcQ", title: "How to squat properly", summary: "Science-based squat technique.", imageUrl: "https://i1.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg" });
  });

  it("RSS 1.0 (RDF) и мусор на входе", () => {
    expect(parseFeed(RDF)).toHaveLength(2);
    expect(parseFeed("<html><body>не лента</body></html>")).toEqual([]);
    expect(parseFeed("<<<")).toEqual([]);
  });

  it("тема: общая лента — по тексту, научная — только про тело", () => {
    const general = src({ classify: true });
    expect(newsTopicFor(general, { title: "Овечкин забросил шайбу", summary: null })).toBe("hockey");
    expect(newsTopicFor(general, { title: "Курс валют вырос", summary: null })).toBe("other");
    const science = src({ classify: true, bodyOnly: true, topic: "science" });
    expect(newsTopicFor(science, { title: "Астрономы нашли экзопланету", summary: null })).toBeNull();
    expect(newsTopicFor(science, { title: "Учёные выяснили, как сон влияет на мышцы", summary: null })).toBe("science");
    expect(newsTopicFor(src({ topic: "tennis" }), { title: "Что угодно", summary: null })).toBe("tennis");
  });

  it("список источников: уникальные id, только https", () => {
    expect(new Set(NEWS_SOURCES.map((s) => s.id)).size).toBe(NEWS_SOURCES.length);
    for (const s of NEWS_SOURCES) expect(s.url.startsWith("https://")).toBe(true);
  });
});

let ctx: TestCtx;
let token: string;
beforeAll(async () => {
  ctx = await setup();
  token = await loginTelegram(ctx.app, 3001);
});
afterAll(async () => teardown(ctx));

describe("обновление ленты и API", () => {
  const sources = [
    src({ id: "sport", url: "https://feeds.example.com/sport", classify: true }),
    src({ id: "video", url: "https://feeds.example.com/yt", kind: "video", lang: "en", topic: "fitness", name: "Канал" }),
    src({ id: "science", url: "https://feeds.example.com/rdf", classify: true, bodyOnly: true, topic: "science" }),
    src({ id: "down", url: "https://feeds.example.com/down" }),
    src({ id: "broken", url: "https://feeds.example.com/broken" }),
  ];
  const fetchImpl = fakeFetch({
    "https://feeds.example.com/sport": { body: RSS },
    "https://feeds.example.com/yt": { body: ATOM_YT },
    "https://feeds.example.com/rdf": { body: RDF },
    "https://feeds.example.com/down": { status: 503 },
    "https://feeds.example.com/broken": { throws: true },
  });

  it("сохраняет новое, пропускает дубликаты и устаревшее, сбой источника не мешает остальным", async () => {
    const r1 = await refreshNews(ctx.db, { sources, fetchImpl, now: NOW });
    const by = Object.fromEntries(r1.map((r) => [r.id, r]));
    expect(by.sport).toMatchObject({ ok: true, parsed: 5, kept: 3, withImage: 2, inserted: 3 }); // трансляция отсеяна
    expect(by.video).toMatchObject({ ok: true, inserted: 1 });
    expect(by.science).toMatchObject({ ok: true, parsed: 2, kept: 1 });
    expect(by.down).toMatchObject({ ok: false, status: 503, inserted: 0 });
    expect(by.broken!.ok).toBe(false);
    expect(by.broken!.error).toContain("fetch failed");

    const r2 = await refreshNews(ctx.db, { sources, fetchImpl, now: NOW });
    expect(r2.reduce((s, r) => s + r.inserted, 0)).toBe(0);
    expect(await ctx.db.newsItem.count()).toBe(5);

    // Устаревшие удаляются при следующем обновлении
    await refreshNews(ctx.db, { sources: [], fetchImpl, now: new Date(NOW.getTime() + 20 * 86_400_000) });
    expect(await ctx.db.newsItem.count()).toBe(0);
    await refreshNews(ctx.db, { sources, fetchImpl, now: NOW });

    // Убранный из списка источник — его новости удаляются
    await refreshNews(ctx.db, { sources: sources.filter((s) => s.id !== "science"), fetchImpl, now: NOW, pruneUnknownSources: true });
    expect(await ctx.db.newsItem.count({ where: { sourceId: "science" } })).toBe(0);
    expect(await ctx.db.newsItem.count()).toBe(4);
    // Сохранённая ранее новость, не проходящая новые правила, удаляется
    await ctx.db.newsItem.create({ data: { sourceId: "sport", sourceName: "Тест", topic: "other", title: "Прогноз и ставки на матч", url: "https://sport.example.com/bet", publishedAt: NOW } });
    await refreshNews(ctx.db, { sources: sources.filter((s) => s.id !== "science"), fetchImpl, now: NOW, pruneUnknownSources: true });
    expect(await ctx.db.newsItem.count({ where: { url: "https://sport.example.com/bet" } })).toBe(0);
    await refreshNews(ctx.db, { sources, fetchImpl, now: NOW });
  });

  it("GET /v1/news: без входа — 401; темы, свой язык, постранично", async () => {
    expect((await ctx.app.inject({ method: "GET", url: "/v1/news" })).statusCode).toBe(401);

    const all = await ctx.app.inject({ method: "GET", url: "/v1/news", headers: auth(token) });
    expect(all.statusCode).toBe(200);
    const body = all.json();
    expect(body.items).toHaveLength(5);
    expect(body.updatedAt).not.toBeNull();
    // Свежие сверху
    const times = body.items.map((i: { publishedAt: string }) => i.publishedAt);
    expect([...times].sort().reverse()).toEqual(times);

    const hockey = (await ctx.app.inject({ method: "GET", url: "/v1/news?topic=hockey", headers: auth(token) })).json();
    expect(hockey.items.map((i: { title: string }) => i.title)).toEqual(["Овечкин забросил шайбу"]);

    const video = (await ctx.app.inject({ method: "GET", url: "/v1/news?topic=fitness", headers: auth(token) })).json().items[0];
    expect(video).toMatchObject({ kind: "video", videoId: "dQw4w9WgXcQ", lang: "en", source: "Канал" });

    const ru = (await ctx.app.inject({ method: "GET", url: "/v1/news?ownLanguage=true", headers: auth(token) })).json();
    expect(ru.items.every((i: { lang: string }) => i.lang === "ru")).toBe(true);
    expect(ru.items).toHaveLength(4);

    const p1 = (await ctx.app.inject({ method: "GET", url: "/v1/news?limit=2", headers: auth(token) })).json();
    expect(p1.items).toHaveLength(2);
    expect(p1.nextCursor).not.toBeNull();
    const p2 = (await ctx.app.inject({ method: "GET", url: `/v1/news?limit=2&before=${encodeURIComponent(p1.nextCursor)}`, headers: auth(token) })).json();
    expect(p2.items[0].publishedAt < p1.items[1].publishedAt).toBe(true);

    expect((await ctx.app.inject({ method: "GET", url: "/v1/news?topic=chess", headers: auth(token) })).statusCode).toBe(400);
  });
});
