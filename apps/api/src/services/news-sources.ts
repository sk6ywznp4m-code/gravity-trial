import type { NewsTopic } from "@form/shared";

/**
 * Источники ленты новостей (этап 4г): открытые RSS/Atom-ленты, которые сами сайты публикуют для чтения в агрегаторах.
 * Показываем только заголовок, короткий анонс, картинку из ленты и ссылку на оригинал.
 *
 * Работоспособность каждой ленты видна в журнале сервера («news refresh»: статус, число новостей, с картинками).
 * Неработающий источник просто пропускается — остальные продолжают обновляться.
 */
export interface NewsSource {
  id: string;
  /** Название для пользователя («Чемпионат»). */
  name: string;
  url: string;
  lang: "ru" | "en";
  kind: "article" | "video";
  /** Тема по умолчанию. */
  topic: NewsTopic;
  /** Общая лента: тему определяем по тексту, а `topic` — если не удалось. */
  classify?: boolean;
  /** Брать только материалы о теле, здоровье и спорте (для общих научных лент). */
  bodyOnly?: boolean;
}

const yt = (id: string, name: string, channelId: string, lang: "ru" | "en", topic: NewsTopic): NewsSource => ({
  id,
  name,
  url: `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`,
  lang,
  kind: "video",
  topic,
});

export const NEWS_SOURCES: NewsSource[] = [
  // Спорт — по видам
  { id: "championat-football", name: "Чемпионат", url: "https://www.championat.com/rss/news/football/", lang: "ru", kind: "article", topic: "football" },
  { id: "championat-hockey", name: "Чемпионат", url: "https://www.championat.com/rss/news/hockey/", lang: "ru", kind: "article", topic: "hockey" },
  { id: "championat-tennis", name: "Чемпионат", url: "https://www.championat.com/rss/news/tennis/", lang: "ru", kind: "article", topic: "tennis" },
  { id: "championat-boxing", name: "Чемпионат", url: "https://www.championat.com/rss/news/boxing/", lang: "ru", kind: "article", topic: "combat" },
  { id: "championat-athletic", name: "Чемпионат", url: "https://www.championat.com/rss/news/athletic/", lang: "ru", kind: "article", topic: "running" },
  { id: "championat-running", name: "Чемпионат", url: "https://www.championat.com/rss/news/running/", lang: "ru", kind: "article", topic: "running" },
  { id: "championat-lifestyle", name: "Чемпионат", url: "https://www.championat.com/rss/news/lifestyle/", lang: "ru", kind: "article", topic: "fitness", classify: true },
  { id: "championat-biathlon", name: "Чемпионат", url: "https://www.championat.com/rss/news/biathlon/", lang: "ru", kind: "article", topic: "winter" },
  // Спорт — общие ленты (тема по тексту)
  { id: "sports-ru", name: "Sports.ru", url: "https://www.sports.ru/rss/all_news.xml", lang: "ru", kind: "article", topic: "other", classify: true },
  { id: "ria-sport", name: "РИА Новости Спорт", url: "https://rsport.ria.ru/export/rss2/index.xml", lang: "ru", kind: "article", topic: "other", classify: true },
  { id: "sport-express", name: "Спорт-Экспресс", url: "https://www.sport-express.ru/services/materials/news/se/", lang: "ru", kind: "article", topic: "other", classify: true },
  // Наука о теле
  { id: "naked-science", name: "Naked Science", url: "https://naked-science.ru/feed", lang: "ru", kind: "article", topic: "science", classify: true, bodyOnly: true },
  { id: "nplus1", name: "N + 1", url: "https://nplus1.ru/rss", lang: "ru", kind: "article", topic: "science", classify: true, bodyOnly: true },
  { id: "sciencedaily-fitness", name: "ScienceDaily", url: "https://www.sciencedaily.com/rss/health_medicine/fitness.xml", lang: "en", kind: "article", topic: "fitness" },
  { id: "sciencedaily-nutrition", name: "ScienceDaily", url: "https://www.sciencedaily.com/rss/health_medicine/nutrition.xml", lang: "en", kind: "article", topic: "science" },
  // Видео (YouTube: ролик встраивается только после нажатия)
  yt("yt-jeff-nippard", "Jeff Nippard", "UC68TLK0mAEzUyHx5x5k-S1Q", "en", "fitness"),
  yt("yt-athlean-x", "ATHLEAN-X", "UCe0TLA0EsQbE-MjuHXevj2A", "en", "fitness"),
  yt("yt-rp", "Renaissance Periodization", "UCfQgsKhHjSyRLOp9mnffqVg", "en", "fitness"),
];
