import {
  classifyNewsTopic,
  cleanNewsText,
  isBodyScienceText,
  isLowValueNews,
  safeHttpsUrl,
  youtubeVideoId,
  type NewsItemDto,
  type NewsKind,
  type NewsListDto,
  type NewsQuery,
  type NewsTopic,
} from "@form/shared";
import { XMLParser } from "fast-xml-parser";
import type { Db } from "../db.js";
import type { NewsSource } from "./news-sources.js";

/** Новость из ленты до сохранения. */
export interface NewsDraft {
  url: string;
  title: string;
  summary: string | null;
  imageUrl: string | null;
  videoId: string | null;
  publishedAt: Date;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  // Сущности HTML в тексте раскрывает cleanNewsText; внешние сущности парсер не загружает.
  processEntities: false,
});

type Node = Record<string, unknown>;
const isNode = (v: unknown): v is Node => !!v && typeof v === "object" && !Array.isArray(v);
const list = (v: unknown): unknown[] => (v == null ? [] : Array.isArray(v) ? v : [v]);

/** Текст узла: строка, число или { "#text": … }. */
function text(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (Array.isArray(v)) return text(v[0]);
  if (isNode(v)) return text(v["#text"]);
  return "";
}
const attr = (v: unknown, name: string): string => (isNode(v) ? text(v[`@_${name}`]) : "");

function firstImgSrc(html: string): string | null {
  const m = html.match(/<img[^>]+src\s*=\s*["']([^"']+)["']/i) ?? html.match(/&lt;img[^&]+src\s*=\s*(?:&quot;|["'])([^"'&]+)/i);
  return m ? m[1]! : null;
}

const IMAGE_EXT = /\.(jpe?g|png|webp|gif|avif)(\?|$)/i;

function pickImage(n: Node, html: string): string | null {
  const candidates: string[] = [];
  for (const e of list(n.enclosure)) {
    const type = attr(e, "type");
    if (type.startsWith("image/") || (!type && IMAGE_EXT.test(attr(e, "url")))) candidates.push(attr(e, "url"));
  }
  const media = [...list(n["media:content"]), ...list(isNode(n["media:group"]) ? n["media:group"]["media:content"] : null)];
  for (const m of media) {
    const medium = attr(m, "medium");
    const type = attr(m, "type");
    if (medium === "image" || type.startsWith("image/") || (!medium && !type && IMAGE_EXT.test(attr(m, "url")))) candidates.push(attr(m, "url"));
  }
  const thumbs = [...list(n["media:thumbnail"]), ...list(isNode(n["media:group"]) ? n["media:group"]["media:thumbnail"] : null)];
  for (const t of thumbs) candidates.push(attr(t, "url"));
  const img = firstImgSrc(html);
  if (img) candidates.push(img);
  for (const c of candidates) {
    const u = safeHttpsUrl(c);
    if (u) return u;
  }
  return null;
}

function atomLink(n: Node): string {
  const links = list(n.link);
  const alt = links.find((l) => isNode(l) && (!attr(l, "rel") || attr(l, "rel") === "alternate")) ?? links[0];
  return isNode(alt) ? attr(alt, "href") : text(alt);
}

function parseDate(...vals: unknown[]): Date | null {
  for (const v of vals) {
    const s = text(v);
    if (!s) continue;
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return null;
}

/** Разбор RSS 2.0 / RSS 1.0 (RDF) / Atom (в том числе ленты YouTube). Неверные записи пропускаются. */
export function parseFeed(xml: string): NewsDraft[] {
  let doc: Node;
  try {
    doc = parser.parse(xml) as Node;
  } catch {
    return [];
  }
  const rss = isNode(doc.rss) && isNode(doc.rss.channel) ? doc.rss.channel.item : undefined;
  const rdf = isNode(doc["rdf:RDF"]) ? doc["rdf:RDF"].item : undefined;
  const atom = isNode(doc.feed) ? doc.feed.entry : undefined;
  const isAtom = atom !== undefined;
  const out: NewsDraft[] = [];
  for (const raw of list(rss ?? rdf ?? atom)) {
    if (!isNode(raw)) continue;
    const link = isAtom ? atomLink(raw) : text(raw.link) || (isNode(raw.guid) || typeof raw.guid === "string" ? text(raw.guid) : "");
    const url = safeHttpsUrl(link);
    const title = cleanNewsText(text(raw.title), 200);
    if (!url || !title) continue;
    const group = isNode(raw["media:group"]) ? raw["media:group"] : {};
    const html = [text(raw["content:encoded"]), text(raw.description), text(raw.summary), text(raw.content), text(group["media:description"])].find(Boolean) ?? "";
    const videoId = text(raw["yt:videoId"]) || youtubeVideoId(url);
    const publishedAt = parseDate(raw.pubDate, raw.published, raw["dc:date"], raw.updated);
    if (!publishedAt) continue;
    const summary = cleanNewsText(html, 280);
    out.push({
      url,
      title,
      summary: summary && summary !== title ? summary : null,
      imageUrl: pickImage(raw, html) ?? (videoId && /^[A-Za-z0-9_-]{11}$/.test(videoId) ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : null),
      videoId: videoId && /^[A-Za-z0-9_-]{11}$/.test(videoId) ? videoId : null,
      publishedAt,
    });
  }
  return out;
}

/** Тема новости: фиксированная для ленты по виду спорта, по тексту — для общих лент. */
export function newsTopicFor(source: NewsSource, d: Pick<NewsDraft, "title" | "summary">): NewsTopic | null {
  const t = `${d.title} ${d.summary ?? ""}`;
  if (isLowValueNews(d.title)) return null;
  if (source.bodyOnly && !isBodyScienceText(t)) return null;
  return source.classify ? (classifyNewsTopic(t) ?? source.topic) : source.topic;
}

export interface NewsSourceResult {
  id: string;
  ok: boolean;
  status?: number;
  error?: string;
  parsed: number;
  kept: number;
  withImage: number;
  inserted: number;
  /** Сколько новостей по темам (для проверки классификации по журналу). */
  topics?: Partial<Record<NewsTopic, number>>;
  /** Пара заголовков для проверки по журналу (публичные заголовки новостей). */
  sample?: string[];
}

export interface RefreshOptions {
  sources: NewsSource[];
  fetchImpl?: typeof fetch;
  now?: Date;
  retentionDays?: number;
  timeoutMs?: number;
  /** Сколько свежих новостей брать из одной ленты за раз. */
  perSource?: number;
  /** Удалить новости источников, которых больше нет в списке (источник убрали — убираем и его новости). */
  pruneUnknownSources?: boolean;
}

const MAX_FEED_BYTES = 3_000_000;

async function fetchFeed(src: NewsSource, fetchImpl: typeof fetch, timeoutMs: number): Promise<{ status: number; body: string }> {
  const res = await fetchImpl(src.url, {
    headers: { "user-agent": "FitAI-NewsReader/1.0", accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5" },
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) return { status: res.status, body: "" };
  const body = await res.text();
  return { status: res.status, body: body.length > MAX_FEED_BYTES ? body.slice(0, MAX_FEED_BYTES) : body };
}

/**
 * Обновление ленты: читает все источники (параллельно, с таймаутом), сохраняет новые новости (дубликаты по URL
 * пропускаются) и удаляет устаревшие. Ошибка одного источника не мешает остальным.
 */
export async function refreshNews(db: Db, opts: RefreshOptions): Promise<NewsSourceResult[]> {
  const now = opts.now ?? new Date();
  const retentionDays = opts.retentionDays ?? 14;
  const oldest = new Date(now.getTime() - retentionDays * 86_400_000);
  const future = new Date(now.getTime() + 60 * 60_000);
  const fetchImpl = opts.fetchImpl ?? fetch;

  const results = await Promise.all(
    opts.sources.map(async (src): Promise<NewsSourceResult> => {
      const r: NewsSourceResult = { id: src.id, ok: false, parsed: 0, kept: 0, withImage: 0, inserted: 0 };
      try {
        const { status, body } = await fetchFeed(src, fetchImpl, opts.timeoutMs ?? 15_000);
        r.status = status;
        if (!body) return r;
        const drafts = parseFeed(body);
        r.parsed = drafts.length;
        const rows = drafts
          .filter((d) => d.publishedAt >= oldest)
          .map((d) => ({ d: { ...d, publishedAt: d.publishedAt > future ? now : d.publishedAt }, topic: newsTopicFor(src, d) }))
          .filter((x): x is { d: NewsDraft; topic: NewsTopic } => x.topic !== null && (src.kind !== "video" || x.d.videoId !== null))
          .sort((a, b) => b.d.publishedAt.getTime() - a.d.publishedAt.getTime())
          .slice(0, opts.perSource ?? 20);
        r.kept = rows.length;
        r.withImage = rows.filter((x) => x.d.imageUrl).length;
        r.topics = {};
        for (const x of rows) r.topics[x.topic] = (r.topics[x.topic] ?? 0) + 1;
        r.sample = rows.slice(0, 2).map((x) => `[${x.topic}] ${x.d.title.slice(0, 80)}`);
        r.ok = true;
        if (rows.length) {
          const res = await db.newsItem.createMany({
            data: rows.map(({ d, topic }) => ({
              sourceId: src.id,
              sourceName: src.name,
              topic,
              kind: src.kind satisfies NewsKind,
              title: d.title,
              summary: d.summary,
              url: d.url,
              imageUrl: d.imageUrl,
              videoId: d.videoId,
              lang: src.lang,
              publishedAt: d.publishedAt,
            })),
            skipDuplicates: true,
          });
          r.inserted = res.count;
        }
      } catch (e) {
        r.error = (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 160);
      }
      return r;
    }),
  );
  await db.newsItem.deleteMany({ where: { publishedAt: { lt: oldest } } });
  if (opts.pruneUnknownSources) {
    await db.newsItem.deleteMany({ where: { sourceId: { notIn: opts.sources.map((s) => s.id) } } });
    // Правила отбора могли измениться — убираем сохранённое ранее, что им больше не соответствует.
    const byId = new Map(opts.sources.map((s) => [s.id, s]));
    const stored = await db.newsItem.findMany({ select: { id: true, sourceId: true, title: true, summary: true } });
    const stale = stored.filter((n) => {
      const src = byId.get(n.sourceId);
      return !src || newsTopicFor(src, n) === null;
    });
    if (stale.length) await db.newsItem.deleteMany({ where: { id: { in: stale.map((n) => n.id) } } });
  }
  return results;
}

/** Лента для пользователя: свежие сверху, по теме, постранично (курсор — время публикации). */
export async function listNews(db: Db, userId: string, q: NewsQuery): Promise<NewsListDto> {
  let lang: string | undefined;
  if (q.ownLanguage) {
    const pref = await db.userPreferences.findUnique({ where: { userId }, select: { locale: true } });
    lang = pref?.locale === "en" ? "en" : "ru";
  }
  const rows = await db.newsItem.findMany({
    where: {
      ...(q.topic !== "all" ? { topic: q.topic } : {}),
      ...(q.before ? { publishedAt: { lt: new Date(q.before) } } : {}),
      ...(lang ? { lang } : {}),
    },
    orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
    take: q.limit + 1,
  });
  const page = rows.slice(0, q.limit);
  const latest = q.before ? null : await db.newsItem.findFirst({ orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  return {
    items: page.map(
      (n): NewsItemDto => ({
        id: n.id,
        topic: n.topic as NewsTopic,
        kind: n.kind as NewsKind,
        title: n.title,
        summary: n.summary,
        url: n.url,
        imageUrl: n.imageUrl,
        videoId: n.videoId,
        source: n.sourceName,
        lang: n.lang === "en" ? "en" : "ru",
        publishedAt: n.publishedAt.toISOString(),
      }),
    ),
    nextCursor: rows.length > q.limit ? page[page.length - 1]!.publishedAt.toISOString() : null,
    updatedAt: latest ? latest.createdAt.toISOString() : null,
  };
}
