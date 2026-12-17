/**
 * Лента новостей спорта и науки о теле (этап 4г).
 * Новости берутся из открытых RSS/Atom-лент: показываются заголовок, короткий анонс, картинка источника и ссылка
 * на оригинал. Видео — ролики YouTube, встраиваются только после нажатия. Пользовательских данных здесь нет.
 */
import { z } from "zod";

export const NEWS_TOPICS = ["football", "hockey", "tennis", "combat", "running", "winter", "fitness", "science", "other"] as const;
export type NewsTopic = (typeof NEWS_TOPICS)[number];
export const NEWS_FILTERS = ["all", ...NEWS_TOPICS] as const;
export type NewsFilter = (typeof NEWS_FILTERS)[number];
export const NEWS_KINDS = ["article", "video"] as const;
export type NewsKind = (typeof NEWS_KINDS)[number];

export const newsQuerySchema = z.object({
  topic: z.enum(NEWS_FILTERS).default("all"),
  /** Курсор: публикации строго раньше этого момента (ISO). */
  before: z.string().datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(30).default(15),
  /** true — только новости на языке пользователя. */
  ownLanguage: z.enum(["true", "false"]).optional().transform((v) => v === "true"),
});
export type NewsQuery = z.infer<typeof newsQuerySchema>;

export interface NewsItemDto {
  id: string;
  topic: NewsTopic;
  kind: NewsKind;
  title: string;
  summary: string | null;
  url: string;
  imageUrl: string | null;
  /** ID ролика YouTube (для встраивания) — только у видео. */
  videoId: string | null;
  source: string;
  lang: "ru" | "en";
  publishedAt: string;
}

export interface NewsListDto {
  items: NewsItemDto[];
  nextCursor: string | null;
  /** Когда лента последний раз обновлялась; null — новостей ещё нет. */
  updatedAt: string | null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", laquo: "«", raquo: "»", mdash: "—", ndash: "–", hellip: "…" };

/** HTML-сущности → символы. */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Текст из HTML: без тегов, скриптов и лишних пробелов, обрезан по слову до `max` символов. */
export function cleanNewsText(html: string | null | undefined, max = 280): string {
  if (!html) return "";
  let s = String(html)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/p>/gi, " ")
    .replace(/<[^>]*>/g, " ");
  s = decodeEntities(decodeEntities(s)).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,.;:—–-]+$/, "")}…`;
}

// URL есть во всех средах выполнения (браузер, Node, React Native), но в пакете нет типов DOM/Node.
type UrlLike = { protocol: string; username: string; password: string; toString(): string };
const UrlCtor = (globalThis as unknown as { URL: new (s: string) => UrlLike }).URL;

/** Только https-ссылки без учётных данных (картинки и ссылки из чужих лент). */
export function safeHttpsUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new UrlCtor(decodeEntities(String(raw).trim()));
    if (u.protocol !== "https:" || u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** ID ролика YouTube из ссылки (watch, youtu.be, shorts, embed). */
export function youtubeVideoId(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = url.match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1]! : null;
}

// ── Тема новости по ключевым словам (для общих лент) ──
// Порядок важен: более узкие темы раньше. Каждое слово — начало слова (основа); «$» в конце — слово целиком.
const TOPIC_WORDS: [NewsTopic, string[]][] = [
  ["hockey", ["хокке", "кхл", "нхл", "nhl", "шайб", "hockey", "stanley cup"]],
  ["football", ["футбол", "рпл$", "апл$", "ла лиг", "лига чемпион", "лиги чемпион", "лига европ", "лиги европ", "бундеслиг", "fifa", "uefa", "уефа", "фифа", "premier league", "champions league", "football", "soccer", "пенальти", "зенит", "спартак", "цска", "реал$", "барселон", "манчестер", "ливерпул", "арсенал", "челси", "бавари", "ювентус"]],
  ["tennis", ["теннис", "tennis", "atp$", "wta$", "уимблдон", "wimbledon", "ролан гаррос", "roland garros", "us open", "australian open", "медведев", "рублев", "андреева", "соболенко", "джокович", "синнер", "алькарас"]],
  ["combat", ["бокс", "boxing", "mma$", "ufc$", "мма$", "бои без", "единоборств", "дзюдо", "борьб", "самбо", "кикбокс", "нокаут", "knockout", "чимаев", "махачев", "усик", "бетербиев", "бивол"]],
  ["winter", ["биатлон", "biathlon", "лыж", "фигурн", "figure skat", "конькобеж", "сноуборд", "бобслей", "керлинг"]],
  ["running", ["легкая атлетик", "легкой атлетик", "легкоатлет", "athletics", "марафон", "marathon", "полумарафон", "забег", "бег$", "бегун", "бегом", "running", "runner", "трейлран", "ультрамарафон", "спринтер"]],
  ["fitness", ["фитнес", "fitness", "тренажер", "силовые", "силовых", "силовой трениров", "бодибилд", "bodybuild", "кроссфит", "crossfit", "пауэрлифт", "powerlift", "тяжелая атлетик", "тяжелой атлетик", "упражнени", "workout", "exercise", "strength training", "resistance training", "гипертроф", "hypertroph"]],
  ["science", ["метаболи", "metabol", "мышц", "muscle", "сон$", "сна$", "недосып", "sleep", "питани", "nutrition", "diet", "диет", "белок", "белка$", "protein", "ожирени", "obesity", "сердц", "сердечн", "heart$", "cardiovascular", "гормон", "hormone", "долголет", "longevity", "старени", "aging", "ageing", "vo2", "калори", "calori", "диабет", "diabet", "холестерин", "cholesterol", "давлени", "blood pressure", "кишечник", "микробиом", "microbiome", "витамин", "vitamin", "похуд", "weight loss", "жиров", "body fat", "здоровь", "health"]],
];

const escapeRe = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const TOPIC_RES: [NewsTopic, RegExp][] = TOPIC_WORDS.map(([topic, words]) => [
  topic,
  new RegExp(
    `(?<![\\p{L}\\p{N}])(?:${words.map((w) => (w.endsWith("$") ? `${escapeRe(w.slice(0, -1))}(?![\\p{L}\\p{N}])` : escapeRe(w))).join("|")})`,
    "u",
  ),
]);

/** Тема по заголовку и анонсу; null — не удалось определить. */
export function classifyNewsTopic(text: string): NewsTopic | null {
  const s = text.toLowerCase().replace(/ё/g, "е");
  for (const [topic, re] of TOPIC_RES) if (re.test(s)) return topic;
  return null;
}

const LOW_VALUE = /(смотреть онлайн|онлайн[- ]трансляци|прямая трансляция|прямую трансляцию|где смотреть|прогноз (и ставк|на матч)|ставк[аи] на|букмекер|коэффициент[ы]? на|watch live|live stream|betting|odds)/i;

/** Анонсы трансляций, прогнозы и ставки — в ленту не берём. */
export function isLowValueNews(title: string): boolean {
  return LOW_VALUE.test(title);
}

/** Есть ли в тексте тема тела и здоровья (фильтр для общих научных лент). */
export function isBodyScienceText(text: string): boolean {
  const t = classifyNewsTopic(text);
  return t === "science" || t === "fitness" || t === "running";
}
